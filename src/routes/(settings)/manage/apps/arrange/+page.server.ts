import { fail, redirect } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { arrangeForAll, readGroups, sharedPage } from '#lib/server/tiles.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	groups: sharedPage().map((g) => ({ name: g.name, tiles: g.tiles.map((t) => ({ id: t.id, name: t.name, icon: t.icon, away: false })) }))
});

export const actions: Actions = {
	save: async ({ request, locals }) => {
		const groups = readGroups(text(await request.formData(), 'groups', 100_000));
		if (!groups) return fail(400, { message: 'That didn’t work. Reload the page and try again.' });
		arrangeForAll(groups);
		audit(locals.user!.name, 'Arranged the Apps page people start with');
		redirect(303, '/manage/apps?arranged');
	}
};
