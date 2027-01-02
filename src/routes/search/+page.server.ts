import { find, genreTitle } from '#lib/server/find.ts';
import { fromLibrary, requestActions } from '#lib/server/requests.ts';
import { connection } from '#lib/server/services/connections.ts';
import { newest, sharesKnown } from '#lib/server/services/media.ts';
import { seerrReady } from '#lib/server/services/seerr.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const { sections, matched, results, near, outside, genres } = await find(locals.user!, q);
	return {
		genres: genres.filter((g) => g.exact).map((g) => ({ title: genreTitle(g), href: g.href, tone: g.href.split('=').at(-1)! })),
		q, matched, results, near,
		connected: connection('plex') !== null, known: sharesKnown(),
		requests: seerrReady(),
		fresh: results.length && q ? [] : [...newest('movie', sections, 4), ...newest('show', sections, 4)].map(fromLibrary),
		outside: outside()
	};
};

export const actions: Actions = { request: requestActions.request };
