import { error, fail, redirect } from '@sveltejs/kit';
import { written } from '#lib/browse.ts';
import { PAGES, type PagedRow } from '#lib/home.ts';
import { browse, forKind, readBrowse } from '#lib/server/browse.ts';
import { favorites, removeFavorite, renameFavorite, saveFavorite } from '#lib/server/favorites.ts';
import { isPlain, withDefaults } from '#lib/server/genre-defaults.ts';
import { askerFor, requestActions } from '#lib/server/requests.ts';
import { historyReady } from '#lib/server/services/history.ts';
import { sectionsFor } from '#lib/server/services/media.ts';
import { seerrReady } from '#lib/server/services/seerr.ts';
import type { Actions, RequestEvent, PageServerLoad } from './$types';

const NOT_FOUND = 'We couldn’t find that page.';
const rowOf = (at: string) => (Object.keys(PAGES) as PagedRow[]).find((id) => PAGES[id] === at) ?? error(404, NOT_FOUND);

/** The full page behind a row on Home. */
export const load: PageServerLoad = async ({ params, url, locals }) => {
	const row = rowOf(params.row);
	const user = locals.user!;
	// A genre begins the way this person wants it.
	const genre = row === 'popular' && seerrReady() && !url.searchParams.has('fav') ? readBrowse(url, row) : null;
	const mine = genre ? withDefaults(genre, user) : '';
	if (mine && isPlain(url)) redirect(303, `${url.pathname}?${mine}`);
	const [{ sections }, asker] = await Promise.all([sectionsFor(user), askerFor(user)]);
	if ((row === 'popular' && !seerrReady()) || (row === 'forYou' && !asker.may.movie && !asker.may.tv)) error(404, NOT_FOUND);
	const other = (query: string) => forKind(row, query, new URLSearchParams(query).get('kind') === 'tv' ? 'movie' : 'tv');
	const f = readBrowse(url, row);
	const now = written(f);
	const same = !!mine && mine === now;
	/** With the other tab, somebody's defaults for that kind take over, and filters that were cleared stay that way. */
	const tab = (query: string) => (same ? query.split('&').filter((p) => /^(kind|genre|mix)=/.test(p)).join('&') : mine ? `${query}&own=1` : query);
	return { history: row === 'popular' && historyReady(), genreDefaults: genre && f.genre.length && user.kind !== 'local' ? (same ? 'on' : mine ? 'off' : 'none') : '', other: row === 'popular' ? tab(other(now).query) : '', ...(await browse(row, readBrowse(url, row), user, asker, sections)), asks: asker.may.movie || asker.may.tv, favorites: favorites(user.id, row).map((x) => ({ ...x, also: row === 'popular' ? other(x.query) : undefined })) };
};

const change = (work: typeof saveFavorite) => async ({ params, request, locals }: RequestEvent) => {
	const answer = work(await request.formData(), locals.user!.id, rowOf(params.row!));
	return answer.ok ? answer : fail(400, answer);
};
export const actions = { request: requestActions.request, save: change(saveFavorite), rename: change(renameFavorite), remove: change(removeFavorite) } satisfies Actions;
