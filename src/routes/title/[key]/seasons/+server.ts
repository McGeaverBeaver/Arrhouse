import { error, json } from '@sveltejs/kit';
import { askerFor, outside, parseSlug } from '#lib/server/requests.ts';
import { inLibrary, seerrReady } from '#lib/server/services/seerr.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import type { AskSeason } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/** The seasons of a show that isn't in the library, for asking in the preview. What may be asked is checked again when it is. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const slug = parseSlug(params.key);
	if (slug?.kind !== 'tv' || !seerrReady()) error(404, 'We couldn’t find that show.');
	const [{ sections }, asker] = await Promise.all([sectionsFor(locals.user!), askerFor(locals.user!)]);
	if (inLibrary('tv', slug.id, sections)) return json([]);
	const { more } = await outside('tv', slug.id, asker);
	return json(more.seasons.map((s): AskSeason => ({ number: s.number, name: s.name, episodes: s.episodes, text: s.status?.text ?? '', canRequest: s.canRequest })));
};
