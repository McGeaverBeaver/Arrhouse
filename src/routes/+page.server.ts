import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { PAGES, type SectionId } from '#lib/home.ts';
import { comingOut, favoritePage, favoriteTitles, soonPage } from '#lib/server/browse.ts';
import { allFavorites } from '#lib/server/favorites.ts';
import { text } from '#lib/server/form.ts';
import { forYou, popularNow, showOthers, type Shown } from '#lib/server/foryou.ts';
import { homeOrder } from '#lib/server/home.ts';
import { alertFor, closeReport, putAside } from '#lib/server/reports.ts';
import { tvFor } from '#lib/server/rows.ts';
import { calendarProblem, calendarReady, week } from '#lib/server/services/calendar.ts';
import { mediaReady, newEpisodes, newest, sectionsFor, sharesKnown } from '#lib/server/services/media.ts';
import { plural } from '#lib/server/text.ts';
import { askerFor, cards, fromLibrary, fromTitle, own, requestActions } from '#lib/server/requests.ts';
import { popularHere } from '#lib/server/services/history.ts';
import { genrePictures, seerrReady } from '#lib/server/services/seerr.ts';
import { leavingFor } from '#lib/server/services/activity.ts';
import type { Actions, PageServerLoad } from './$types';

const ROW = 16;
const genresFor = (kind: 'movie' | 'tv') => genrePictures(kind).then((all) => all.map((g) => ({ key: String(g.id), title: g.name, backdrop: g.picture })), () => []);

export const load: PageServerLoad = async ({ locals }) => {
	const [{ sections, matched }, asker] = await Promise.all([sectionsFor(locals.user!), askerFor(locals.user!)]);
	const { order, off, favorites } = homeOrder(locals.user!);
	const saved = new Map(favorites.some((f) => !off.includes(f.id)) ? allFavorites(locals.user!.id).map((f) => [`fav${f.id}`, f]) : []);
	const toAsk = async (id: SectionId, row: typeof forYou) => {
		const { titles, more }: Shown = off.includes(id) ? { titles: [], more: false } : await row(locals.user!, asker, ROW).catch(() => ({ titles: [], more: false }));
		return { cards: titles.map((t) => fromTitle(t, asker, sections)), more };
	};
	const soon = (id: 'soonMovies' | 'soonShows', kind: 'movie' | 'tv') => ({
		href: `/browse/${PAGES.popular}?${soonPage(kind)}`,
		cards: off.includes(id) || !seerrReady() ? Promise.resolve([]) : comingOut(kind, locals.user!, asker, sections, ROW).catch(() => [])
	});
	const movies = newest('movie', sections, ROW + 1);
	// The big picture at the top needs a wide one from the library.
	const top = movies.find((m) => m.art);
	return {
		leaving: await leavingFor(locals.rights, sections),
		matched, order: order.filter((id) => !off.includes(id)), alert: alertFor(locals.user!, locals.rights, sections),
		asked: await cards(own(asker).slice(0, 3), asker, sections, false),
		popular: toAsk('popular', popularNow),
		forYou: toAsk('forYou', forYou),
		soonMovies: soon('soonMovies', 'movie'), soonShows: soon('soonShows', 'tv'),
		favorites: favorites.filter((f) => !off.includes(f.id)).map((f) => {
			const { page, query } = saved.get(f.id)!;
			return {
				id: f.id, name: f.name, mixed: f.shows.movie && f.shows.tv, href: `/browse/${PAGES[page]}?${favoritePage(page, query, f.shows)}&fav=${f.id.slice(3)}`,
				cards: page === 'popular' && !seerrReady() ? Promise.resolve([]) : favoriteTitles(page, query, f.shows, ROW, locals.user!, asker, sections).catch(() => [])
			};
		}),
		genres: off.includes('genres') || !seerrReady() ? Promise.resolve([]) : genresFor('movie'),
		showGenres: off.includes('genres') || !seerrReady() ? Promise.resolve([]) : genresFor('tv'),
		connected: mediaReady(), known: sharesKnown(),
		feature: top ? fromLibrary(top) : null,
		movies: movies.filter((m) => m !== top).slice(0, ROW).map((m) => fromLibrary(m)),
		episodes: newEpisodes(sections, ROW).map((e) => ({ ...fromLibrary(e.item), note: plural(e.count, 'new episode') })),
		watched: popularHere(sections, ROW).map((i) => fromLibrary(i)),
		tv: tvFor(locals.user!),
		calendar: calendarReady() && matched,
		week: week(sections, movies.length > 0),
		weekProblem: locals.user!.role === 'admin' ? calendarProblem() : ''
	};
};

/** The number of a report, for whoever looks after them. This page is for everyone, so hooks.server.ts doesn't check it. */
async function reportId({ request, locals }: RequestEvent): Promise<number> {
	if (!locals.rights.includes('reports')) error(403, 'This is for admins.');
	return Number(text(await request.formData(), 'id'));
}

export const actions: Actions = {
	fixed: async (event) => {
		const said = closeReport(await reportId(event), true, event.locals.user!.name);
		return said.ok ? said : fail(400, said);
	},
	aside: async (event) => {
		const id = await reportId(event);
		if (!Number.isInteger(id) || id < 1) return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		putAside(event.locals.user!, id);
		return { ok: true, message: 'Put aside. You can still find it in Activity.' };
	},
	others: async ({ request, locals }) => {
		const row = text(await request.formData(), 'row');
		if (row !== 'forYou' && row !== 'popular') return fail(400, { ok: false, message: 'That didn’t work. Reload the page and try again.' });
		showOthers(locals.user!, row);
		return { ok: true, message: '' };
	},
	request: requestActions.request
};
