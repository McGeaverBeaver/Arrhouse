import { error } from '@sveltejs/kit';
import { person } from '#lib/server/people.ts';
import { askerFor, requestActions } from '#lib/server/requests.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!/^[1-9]\d{0,8}$/.test(params.id)) error(404, 'We couldn’t find that person.');
	const [{ sections }, asker] = await Promise.all([sectionsFor(locals.user!), askerFor(locals.user!)]);
	const { like, by: _, ...about } = await person(locals.user!, asker, sections, Number(params.id));
	// Arrives after the page itself.
	return { about, like: like() };
};

export const actions: Actions = { request: requestActions.request };
