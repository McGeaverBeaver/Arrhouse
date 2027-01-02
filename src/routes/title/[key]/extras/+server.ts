import { json } from '@sveltejs/kit';
import { extrasFor, parseSlug } from '#lib/server/requests.ts';
import { bellOf } from '#lib/server/bells.ts';
import { getItem, sectionsFor } from '#lib/server/services/media.ts';
import { runOfItem } from '#lib/server/services/seasons.ts';
import { tmdbId } from '#lib/server/services/seerr.ts';
import type { RequestHandler } from './$types';

/** What the preview adds once it's open: the trailers, and whether a show goes on. Nothing when somebody can't see the title. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const slug = parseSlug(params.key);
	const { sections } = await sectionsFor(locals.user!);
	if (slug) return json({ ...(await extrasFor(slug.kind, slug.id)), bell: await bellOf(locals.user!, slug.kind, slug.id, sections) });
	const item = getItem(params.key, sections);
	if (!item) return json({ trailers: [], run: '', year: '' });
	const [kind, id] = [item.type === 'movie' ? 'movie' as const : 'tv' as const, tmdbId(item.guids)];
	const more = { ...(await extrasFor(kind, id)), slug: id ? `${kind}-${id}` : '', bell: await bellOf(locals.user!, kind, id, sections) };
	return json({ ...more, run: more.run || runOfItem(item), year: String(item.year ?? '') });
};
