import { error, json } from '@sveltejs/kit';
import { askerFor, moreAbout, outside, parseSlug } from '#lib/server/requests.ts';
import { episodesReady, episodesToAsk } from '#lib/server/services/episodes.ts';
import { inLibrary, seerrReady } from '#lib/server/services/seerr.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import { roomFor } from '#lib/server/rules.ts';
import type { AskEpisode, AskSeason, AskShow } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/** The seasons of a show that aren't in the library, for asking, or the episodes of one season of any show. What may be asked is checked again when it is. */
export const GET: RequestHandler = async ({ params, url, locals }) => {
	const slug = parseSlug(params.key);
	if (slug?.kind !== 'tv' || !seerrReady()) error(404, 'We couldn’t find that show.');
	const [{ sections }, asker] = await Promise.all([sectionsFor(locals.user!), askerFor(locals.user!)]);
	const item = inLibrary('tv', slug.id, sections);
	if (url.searchParams.has('season')) {
		const season = Number(url.searchParams.get('season'));
		if (!asker.may.tv || !episodesReady() || !Number.isInteger(season) || season < 1 || season > 9999) error(404, 'We couldn’t find that season.');
		const list = await episodesToAsk(slug.id, season, sections).catch(() => error(502, 'We can’t look that up right now.'));
		return json(list.map(({ number, title, text, canRequest }): AskEpisode => ({ number, title, text, canRequest })));
	}
	const more = item ? await moreAbout(item, asker) : (await outside('tv', slug.id, asker)).more;
	const room = asker.account ? roomFor(locals.user!, asker.account, slug.id) : { itself: false, had: [], show: 0, left: null };
	return json({ room, seasons: more.seasons.filter((s) => s.status).map((s): AskSeason => ({ number: s.number, name: s.name, episodes: s.episodes, text: s.status?.text ?? '', canRequest: s.canRequest, pick: s.pick, year: s.year ?? '' })) } satisfies AskShow);
};
