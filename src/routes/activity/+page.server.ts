import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { queueOf } from '#lib/rights.ts';
import { waitingCount } from '#lib/server/attention.ts';
import { backupFailed, lastBackup } from '#lib/server/backups.ts';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { tasksFor } from '#lib/server/tasks.ts';
import { closeReport, reports } from '#lib/server/reports.ts';
import { activity, queueFor, changeDownload, clearStuck, fixProblem, forgetActivity, importNow, keepTitle, setPaused, type Done } from '#lib/server/services/activity.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import type { Arr } from '#lib/server/services/arr.ts';
import type { Actions, PageServerLoad } from './$types';

const isAdmin = (locals: App.Locals) => locals.user!.role === 'admin';
/** The downloads that someone may see and change. */
const whose = (locals: App.Locals) => queueOf(isAdmin(locals), locals.rights);

export const load: PageServerLoad = async ({ locals, url }) => ({
	activity: await (isAdmin(locals) ? activity(locals.user!) : queueFor(locals.user!, whose(locals))), added: url.searchParams.has('added'),
	tasks: tasksFor(locals),
	waiting: locals.rights.includes('requests') ? waitingCount() : 0,
	backup: isAdmin(locals) && backupFailed() ? { why: lastBackup().error, mine: locals.owner } : null,
	reports: locals.rights.includes('reports') ? reports((await sectionsFor(locals.user!)).sections) : []
});

/** Everyone gets this page who has something to do there, so each action checks whether it's theirs. */
const act = (work: (id: string, what: string, mine: Arr[], who: string, admin: boolean) => Promise<Done> | null, forAdmins = false) => async ({ request, locals }: RequestEvent) => {
	const [mine, admin] = [whose(locals), isAdmin(locals)];
	if (!mine.length || (forAdmins && !admin)) error(403, 'This is for admins.');
	const data = await request.formData();
	const who = locals.user!.name;
	try {
		const done = await work(text(data, 'id'), text(data, 'do'), mine, who, admin);
		if (!done) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		audit(who, done.log);
		return { ok: true, message: done.message };
	} catch (wrong) {
		if (!(wrong instanceof ServiceError)) throw wrong;
		return fail(400, { ok: false, message: wrong.message });
	} finally {
		forgetActivity();
	}
};

export const actions: Actions = {
	report: async ({ request, locals }) => {
		if (!locals.rights.includes('reports')) error(403, 'This is for admins.');
		const data = await request.formData();
		const what = text(data, 'do');
		const said = what === 'fixed' || what === 'remove' ? closeReport(Number(text(data, 'id')), what === 'fixed', locals.user!.name) : { ok: false, message: 'That didn’t work. Reload the page and try again.' };
		return said.ok ? said : fail(400, said);
	},
	all: act((_, what) => (what === 'pause' || what === 'resume' ? setPaused(what === 'pause') : null), true),
	download: act((id, what, mine, _, admin) => (what === 'pause' || what === 'resume' || what === 'up' || what === 'again' || what === 'remove' ? changeDownload(id, what, admin ? null : mine) : null)),
	fix: act((id, what, mine) => (what === 'import' ? importNow(id, mine) : what === 'again' || what === 'remove' ? fixProblem(id, what, mine) : null)),
	stuck: act((_, __, mine) => clearStuck(mine)),
	keep: act((id, _, __, who) => keepTitle(id, who), true)
};
