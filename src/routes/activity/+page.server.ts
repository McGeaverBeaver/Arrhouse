import { fail, type RequestEvent } from '@sveltejs/kit';
import { waitingCount } from '#lib/server/attention.ts';
import { backupFailed, lastBackup } from '#lib/server/backups.ts';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { closeReport, reports } from '#lib/server/reports.ts';
import { activity, changeDownload, clearStuck, fixProblem, forgetActivity, importNow, keepTitle, setPaused, type Done } from '#lib/server/services/activity.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => ({
	activity: await activity(locals.user!), added: url.searchParams.has('added'),
	waiting: waitingCount(),
	backup: backupFailed() ? { why: lastBackup().error, mine: locals.owner } : null,
	reports: reports((await sectionsFor(locals.user!)).sections)
});

const act = (work: (id: string, what: string, who: string) => Promise<Done> | null) => async ({ request, locals }: RequestEvent) => {
	const data = await request.formData();
	const who = locals.user!.name;
	try {
		const done = await work(text(data, 'id'), text(data, 'do'), who);
		if (!done) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		audit(who, done.log);
		return { ok: true, message: done.message };
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return fail(400, { ok: false, message: error.message });
	} finally {
		forgetActivity();
	}
};

export const actions: Actions = {
	report: async ({ request, locals }) => {
		const data = await request.formData();
		const what = text(data, 'do');
		const said = what === 'fixed' || what === 'remove' ? closeReport(Number(text(data, 'id')), what === 'fixed', locals.user!.name) : { ok: false, message: 'That didn’t work. Reload the page and try again.' };
		return said.ok ? said : fail(400, said);
	},
	all: act((_, what) => (what === 'pause' || what === 'resume' ? setPaused(what === 'pause') : null)),
	download: act((id, what) => (what === 'pause' || what === 'resume' || what === 'up' || what === 'again' || what === 'remove' ? changeDownload(id, what) : null)),
	fix: act((id, what) => (what === 'import' ? importNow(id) : what === 'again' || what === 'remove' ? fixProblem(id, what) : null)),
	stuck: act(() => clearStuck()),
	keep: act((id, _, who) => keepTitle(id, who))
};
