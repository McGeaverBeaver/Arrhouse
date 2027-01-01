import { json } from '@sveltejs/kit';
import { extrasFor, parseSlug } from '#lib/server/requests.ts';
import { getItem, sectionsFor } from '#lib/server/services/media.ts';
import { runOfItem } from '#lib/server/services/seasons.ts';
import { tmdbId } from '#lib/server/services/seerr.ts';
import type { RequestHandler } from './$types';

/** What the preview adds once it's open: the trailers, and whether a show goes on. Nothing when somebody can't see the title. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const slug = parseSlug(params.key);
	if (slug) return json(await extrasFor(slug.kind, slug.id));
	const item = getItem(params.key, (await sectionsFor(locals.user!)).sections);
	if (!item) return json({ trailers: [], run: '', year: '' });
	const more = await extrasFor(item.type === 'movie' ? 'movie' : 'tv', tmdbId(item.guids));
	return json({ ...more, run: more.run || runOfItem(item), year: String(item.year ?? '') });
};
