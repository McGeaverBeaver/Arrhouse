import { fail, type RequestEvent } from '@sveltejs/kit';
import { isDay, MOST, type Schedule, type Unit } from '#lib/schedule.ts';
import { MIN_PASSWORD } from '#lib/server/backup.ts';
import { backUp, lastBackup, looked, MOST_KEPT, nextBackup, nowHere, plan, savePlan, stopPlan, usual, type Plan } from '#lib/server/backups.ts';
import { audit, getSecret } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { restoreActions, typedPassword } from '#lib/server/restore-form.ts';
import { cleanUrl } from '#lib/server/services/connections.ts';
import { ago } from '#lib/server/text.ts';
import { parts } from '#lib/server/webdav.ts';
import type { Actions, PageServerLoad } from './$types';

const PROBLEMS: Record<string, string> = {
	short: `Use a password of at least ${MIN_PASSWORD} characters.`,
	differs: 'The two passwords aren’t the same.',
	failed: 'The backup could not be made. If it says nothing more under Automatic backups, the container’s log does.'
};

export const load: PageServerLoad = ({ locals, url }) => {
	const p = plan();
	const { at, error } = lastBackup();
	const next = nextBackup();
	const problem = url.searchParams.get('problem') ?? '';
	return {
		plan: p, schedule: p ?? usual(), least: MIN_PASSWORD, mostKept: MOST_KEPT, now: nowHere(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' '),
		last: at ? ago(at) : '', error, next: next === null ? '' : next <= Date.now() ? 'in a moment' : `on ${new Date(next).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
		problem: Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem] : '', found: looked(locals.user!)
	};
};

/** A sentence when something about it isn't right. */
function readSchedule(data: FormData): Schedule | string {
	const every = (['day', 'week', 'month'] as Unit[]).find((u) => u === text(data, 'every'));
	const [step, date, time, from] = [Number(text(data, 'step')), Number(text(data, 'date') || 1), text(data, 'time'), text(data, 'from')];
	const days = [...new Set(data.getAll('days').map(Number))].sort();
	if (!every || !Number.isInteger(step) || step < 1 || step > MOST[every]) return `Pick how often: up to ${MOST.day} days, ${MOST.week} weeks or ${MOST.month} months.`;
	if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7) || !Number.isInteger(date) || date < 1 || date > 31) return 'Pick a day.';
	if (every === 'week' && !days.length) return 'Pick at least one day of the week.';
	if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return 'Enter a time.';
	if (!isDay(from)) return 'Enter the day to start on.';
	return { every, step, days: days.length ? days : usual().days, date, time, from };
}

const no = (id: string, message: string) => fail(400, { id, ok: false, message });

export const actions: Actions = {
	...restoreActions(() => false),
	plan: async ({ request, locals }: RequestEvent) => {
		const data = await request.formData();
		const old = plan();
		const to = (['folder', 'nextcloud', 'webdav'] as const).find((t) => t === text(data, 'to'));
		const keep = Number(text(data, 'keep'));
		if (!to) return no('plan', 'Pick where to.');
		const schedule = readSchedule(data);
		if (typeof schedule === 'string') return no('plan', schedule);
		if (!Number.isInteger(keep) || keep < 1 || keep > MOST_KEPT) return no('plan', `Keep between 1 and ${MOST_KEPT} backups.`);
		const password = typedPassword(data, 'password') || (old ? getSecret('backup') : '');
		if (password.length < MIN_PASSWORD) return no('plan', PROBLEMS.short);
		if (data.get('password') && data.get('password') !== data.get('again')) return no('plan', PROBLEMS.differs);
		const p: Plan = { ...schedule, to, keep, url: '', user: '', path: '' };
		let davPassword = '';
		if (to !== 'folder') {
			const url = cleanUrl(text(data, `${to}Url`, 1000));
			if (!url) return no('plan', 'Enter a full address that starts with https://');
			p.url = url;
			p.user = text(data, 'user');
			if (!p.user) return no('plan', 'Enter the username.');
			if (to === 'nextcloud') {
				p.path = parts(text(data, 'path')).join('/');
				if (!p.path) return no('plan', 'Enter the name of a folder. It is made when it isn’t there yet.');
			}
			davPassword = typedPassword(data, 'davPassword');
			// A saved password only goes where it was meant for.
			if (!davPassword && old && old.to !== 'folder' && old.user === p.user && new URL(old.url).origin === new URL(url).origin) davPassword = getSecret('webdav');
			if (!davPassword) return no('plan', to === 'nextcloud' ? 'Enter the app password.' : 'Enter the password.');
		}
		const { problem, made } = await savePlan(p, password, davPassword);
		if (problem) return no('plan', problem);
		audit(locals.user!.name, `${old ? 'Changed' : 'Turned on'} automatic backups`);
		return { id: 'plan', ok: true, message: !made ? 'Saved.' : old ? 'Saved, and a backup is made.' : 'Saved, and the first backup is made.' };
	},
	now: async ({ locals }: RequestEvent) => {
		const problem = await backUp();
		if (problem) return no('now', problem);
		audit(locals.user!.name, 'Made a backup');
		return { id: 'now', ok: true, message: 'The backup is made.' };
	},
	stop: ({ locals }: RequestEvent) => {
		stopPlan();
		audit(locals.user!.name, 'Turned automatic backups off');
		return { id: 'now', ok: true, message: 'Automatic backups are off. The ones that were made are still there.' };
	}
};
