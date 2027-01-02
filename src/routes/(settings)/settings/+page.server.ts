import { fail } from '@sveltejs/kit';
import { alertsFor, setAlert } from '#lib/server/alerts.ts';
import { bellsOf, hearAgain, ring } from '#lib/server/bells.ts';
import { text } from '#lib/server/form.ts';
import { publicKey } from '#lib/server/push.ts';
import { parseSlug, tally } from '#lib/server/requests.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => ({
	tally: tally(locals.user!).catch(() => null),
	// Signing in with the code of the container isn't anybody's own account.
	...(locals.user!.kind === 'local' ? { alerts: [], bells: [], pushKey: '' } : { alerts: alertsFor(locals), bells: bellsOf(locals.user!.id), pushKey: publicKey() })
});

export const actions: Actions = {
	alert: async ({ request, locals }) => {
		const data = await request.formData();
		if (locals.user!.kind !== 'local' && text(data, 'kind') === 'follows' && data.has('on')) return void (await hearAgain(locals.user!));
		if (locals.user!.kind === 'local' || !setAlert(locals.user!.id, text(data, 'kind'), data.has('on'))) return fail(400, { ok: false });
	},
	stop: async ({ request, locals }) => {
		const slug = parseSlug(text(await request.formData(), 'title'));
		if (!slug) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		return ring(locals.user!, slug.kind, slug.id, false);
	}
};
