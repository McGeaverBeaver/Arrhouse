import { json } from '@sveltejs/kit';
import { parseSlug, trailersFor } from '#lib/server/requests.ts';
import { getItem, sectionsFor } from '#lib/server/services/media.ts';
import { tmdbId } from '#lib/server/services/seerr.ts';
import type { RequestHandler } from './$types';

/** The trailers of a title, for the preview. None when somebody can't see the title. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const slug = parseSlug(params.key);
	if (slug) return json(await trailersFor(slug.kind, slug.id));
	const item = getItem(params.key, (await sectionsFor(locals.user!)).sections);
	return json(item ? await trailersFor(item.type === 'movie' ? 'movie' : 'tv', tmdbId(item.guids)) : []);
};
