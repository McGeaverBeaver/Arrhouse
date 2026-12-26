import { fail } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { checksUpdates, checkUpdate, lastCheck, releasePage, turnUpdates, update, VERSION } from '#lib/server/update.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const next = update();
	return { on: checksUpdates(), at: lastCheck() ? new Date(lastCheck()).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' }) : '', notes: releasePage(next || VERSION) };
};

export const actions: Actions = {
	turn: async ({ request, locals }) => {
		const on = (await request.formData()).has('on');
		turnUpdates(on);
		audit(locals.user!.name, `Turned ${on ? 'on' : 'off'} looking for updates`);
		return { ok: true, message: '' };
	},
	check: async () => {
		if (!checksUpdates()) return fail(400, { ok: false, message: 'Looking for updates is turned off.' });
		const problem = await checkUpdate();
		if (problem) return fail(502, { ok: false, message: problem });
		return { ok: true, message: update() ? '' : 'This is the newest version.' };
	}
};
