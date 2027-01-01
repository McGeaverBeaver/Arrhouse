import { error, json } from '@sveltejs/kit';
import { askerFor, outside, parseSlug } from '#lib/server/requests.ts';
import { episodesReady, episodesToAsk } from '#lib/server/services/episodes.ts';
import { inLibrary, seerrReady } from '#lib/server/services/seerr.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import type { AskEpisode, AskSeason } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/** The seasons of a show that isn't in the library, for asking in the preview, or the episodes of one season of any show. What may be asked is checked again when it is. */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const slug = parseSlug(params.key);
	if (slug?.kind !== 'tv' || !seerrReady()) error(404, 'We couldn’t find that show.');
	const [{ sections }, asker] = await Promise.all([sectionsFor(locals.user!), askerFor(locals.user!)]);
	const item = inLibrary('tv', slug.id, sections);
	if (url.searchParams.has('season')) {
		const season = Number(url.searchParams.get('season'));
		if (!asker.may.tv || !episodesReady() || !Number.isInteger(season) || season < 1 || season > 9999) error(404, 'We couldn’t find that season.');
		const list = await episodesToAsk(slug.id, season, Boolean(item)).catch(() => error(502, 'We can’t look that up right now.'));
		return json(list.map(({ number, title, text, canRequest }): AskEpisode => ({ number, title, text, canRequest })));
	}
	if (item) return json([]);
	const { more } = await outside('tv', slug.id, asker);
	return json(more.seasons.map((s): AskSeason => ({ number: s.number, name: s.name, episodes: s.episodes, text: s.status?.text ?? '', canRequest: s.canRequest, pick: s.pick })));
};
