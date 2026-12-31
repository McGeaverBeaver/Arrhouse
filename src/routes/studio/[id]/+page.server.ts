import { error } from '@sveltejs/kit';
import { studio } from '#lib/server/people.ts';
import { askerFor, requestActions } from '#lib/server/requests.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import type { Actions, PageServerLoad } from './$types';

/** "420" is a studio, and "tv-49" the network of a show. */
export const load: PageServerLoad = async ({ params, locals }) => {
	const [, tv, id] = params.id.match(/^(tv-)?([1-9]\d{0,8})$/) ?? error(404, 'We couldn’t find that studio.');
	const [{ sections }, asker] = await Promise.all([sectionsFor(locals.user!), askerFor(locals.user!)]);
	const { like, by: _, ...about } = await studio(locals.user!, asker, sections, tv ? 'tv' : 'movie', Number(id));
	// Arrives after the page itself.
	return { about, like: like() };
};

export const actions: Actions = { request: requestActions.request };
