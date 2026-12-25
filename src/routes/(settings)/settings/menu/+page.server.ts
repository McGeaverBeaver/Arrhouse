import { fail } from '@sveltejs/kit';
import { text } from '#lib/server/form.ts';
import { arrangeMine, forgetOrder, hasOwnOrder, tilesFor } from '#lib/server/tiles.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => ({ tiles: tilesFor(locals.user!), own: hasOwnOrder(locals.user!), personal: locals.user!.kind !== 'local' });

const numbers = (data: FormData, name: string) => text(data, name, 20_000).split(',').map(Number);

export const actions: Actions = {
	save: async ({ request, locals }) => {
		if (locals.user!.kind === 'local') return fail(400, { ok: false, message: 'The emergency sign-in has no apps of its own.' });
		const data = await request.formData();
		if (!data.has('order') || !data.has('away')) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		arrangeMine(locals.user!, numbers(data, 'order'), numbers(data, 'away'));
	},
	reset: ({ locals }) => {
		forgetOrder(locals.user!);
		return { ok: true, message: 'Your apps are in the usual order again.' };
	}
};
