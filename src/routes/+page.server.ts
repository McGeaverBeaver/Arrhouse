import { error, fail, type RequestEvent } from '@sveltejs/kit';
import type { SectionId } from '#lib/home.ts';
import { toCard } from '#lib/server/cards.ts';
import { text } from '#lib/server/form.ts';
import { forYou, popularNow, showOthers, type Shown } from '#lib/server/foryou.ts';
import { homeOrder } from '#lib/server/home.ts';
import { alertFor, closeReport, putAside } from '#lib/server/reports.ts';
import { tvFor } from '#lib/server/rows.ts';
import { calendarProblem, week } from '#lib/server/services/calendar.ts';
import { mediaReady, newEpisodes, newest, playUrl, sectionsFor, sharesKnown } from '#lib/server/services/media.ts';
import { plural } from '#lib/server/text.ts';
import { askerFor, cards, fromLibrary, fromTitle, own, requestActions } from '#lib/server/requests.ts';
import { popularHere } from '#lib/server/services/history.ts';
import { genrePictures, seerrReady } from '#lib/server/services/seerr.ts';
import { isCurrent } from '#lib/server/watched.ts';
import type { Actions, PageServerLoad } from './$types';

const ROW = 16;

export const load: PageServerLoad = async ({ locals }) => {
	const [{ sections, matched }, asker] = await Promise.all([sectionsFor(locals.user!), askerFor(locals.user!)]);
	const { order, off } = homeOrder(locals.user!);
	const toAsk = async (id: SectionId, row: typeof forYou) => {
		const { titles, more }: Shown = off.includes(id) ? { titles: [], more: false } : await row(locals.user!, asker, ROW).catch(() => ({ titles: [], more: false }));
		return { cards: titles.map((t) => fromTitle(t, asker, sections)), more };
	};
	const movies = newest('movie', sections, ROW + 1);
	// The big picture at the top needs a wide one from the library.
	const top = movies.find((m) => m.art);
	return {
		matched, order: order.filter((id) => !off.includes(id)), alert: alertFor(locals.user!, locals.rights, sections),
		asked: await cards(own(asker).filter(isCurrent).slice(0, 3), asker, sections, false),
		popular: toAsk('popular', popularNow),
		forYou: toAsk('forYou', forYou),
		genres: off.includes('genres') || !seerrReady() ? Promise.resolve([]) : genrePictures().then((all) => all.map((g) => ({ key: String(g.id), title: g.name, backdrop: g.picture })), () => []),
		connected: mediaReady(), known: sharesKnown(),
		feature: top ? { ...toCard(top), play: playUrl(top.key) } : null,
		movies: movies.filter((m) => m !== top).slice(0, ROW).map((m) => fromLibrary(m)),
		episodes: newEpisodes(sections, ROW).map((e) => ({ ...fromLibrary(e.item), note: plural(e.count, 'new episode') })),
		watched: popularHere(sections, ROW).map((i) => fromLibrary(i)),
		tv: tvFor(locals.user!),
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
