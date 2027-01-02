import { error, fail } from '@sveltejs/kit';
import { defaultsForm, saveGenreDefaults } from '#lib/server/genre-defaults.ts';
import { seerrReady } from '#lib/server/services/seerr.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!seerrReady() || locals.user!.kind === 'local') error(404, 'We couldn’t find that page.');
	return { defaults: await defaultsForm(locals.user!) };
};

export const actions: Actions = {
	save: async ({ request, locals }) => {
		const answer = saveGenreDefaults(await request.formData(), locals.user!);
		return answer.ok ? answer : fail(400, answer);
	}
};
