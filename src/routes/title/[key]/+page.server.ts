import { error, fail, redirect } from '@sveltejs/kit';
import { kindsOf } from '#lib/rights.ts';
import { toCard } from '#lib/server/cards.ts';
import { runOfItem, seasonsOf } from '#lib/server/services/seasons.ts';
import { askerFor, byImdb, byImdbLater, byRotten, cancellable, genreLinks, imdbId, likeIt, moreAbout, outside, parseSlug, partsOf, requestActions, seriesRow } from '#lib/server/requests.ts';
import { report, reportedBy } from '#lib/server/reports.ts';
import { bellOf } from '#lib/server/bells.ts';
import { getItem, playUrl, sectionsFor } from '#lib/server/services/media.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { managerOf, placeOf } from '#lib/server/services/manage.ts';
import { inLibrary, seerrReady, titleStatus, tmdbId } from '#lib/server/services/seerr.ts';
import { plural, runtime } from '#lib/server/text.ts';
import { findTrailer } from '#lib/trailer.ts';
import { leavingFor } from '#lib/server/services/activity.ts';
import type { Actions, PageServerLoad } from './$types';

const ready = { state: 'ready' as const, step: 0, text: 'Ready to watch', percent: null };

/** What somebody manages, by its number in Radarr or Sonarr. It may not be in the library yet, and then it still gets a page. */
async function toManage(key: string, locals: App.Locals, search: string) {
	if (!kindsOf(locals.rights).length) error(404, 'We couldn’t find that title. It may have been removed.');
	const t = await placeOf(key, managerOf(locals)).catch((e) => error(404, e instanceof ServiceError ? e.message : 'We couldn’t find that title. It may have been removed.'));
	if ('at' in t) redirect(303, `/title/${t.at}${search}`);
	return {
		item: { key, title: t.title, note: '', summary: t.summary, poster: `/img/library/${t.kind}/${t.id}`, backdrop: '', meta: [t.kind === 'movie' ? 'Movie' : 'Show', t.year].filter(Boolean).join(' · ') },
		play: '', trailer: findTrailer(t.title, t.year ?? ''), status: { state: 'none' as const, step: 0, text: 'Not in the library', percent: null }, asked: '', show: t.kind === 'tv', canReport: false, reported: false, request: '', cancel: [], parts: [], note: '',
		more: Promise.resolve(null), run: '' as const, imdb: [], rotten: Promise.resolve([]), only: true, genre: '', genres: [], bell: null, slug: '', series: Promise.resolve(null), like: Promise.resolve([])
	};
}

export const load: PageServerLoad = async ({ params, locals, url, untrack }) => {
	if (/^(radarr|sonarr)-\d{1,9}$/.test(params.key)) return toManage(params.key, locals, untrack(() => url.search));
	const user = locals.user!;
	const [{ sections }, asker] = await Promise.all([sectionsFor(user), askerFor(user)]);
	const decides = locals.rights.includes('requests');
	const slug = parseSlug(params.key);
	if (!slug) {
		const item = getItem(params.key, sections);
		if (!item) error(404, 'We couldn’t find that title. It may have been removed.');
		const [kind, id, imdb] = [item.type === 'movie' ? 'movie' as const : 'tv' as const, tmdbId(item.guids), imdbId(item.guids)];
		const rotten = byRotten(kind, id);
		return {
			bell: await bellOf(user, kind, id, sections), slug: `${kind}-${id}`,
			leaves: (await leavingFor(locals.rights, sections, item))[0] ?? null,
			item: toCard(item), genre: item.genre, genres: [], play: playUrl(item.key), trailer: findTrailer(item.title, item.year ?? ''), status: ready, asked: '', show: item.type === 'show', canReport: true, reported: reportedBy(user.id, item.key), request: '', cancel: cancellable(kind, id, asker, decides), parts: partsOf(kind, id, asker), note: '',
			// Arrives after the page itself, so a slow Plex doesn't hold it up.
			series: kind === 'movie' ? seriesRow(id, asker).catch(() => null) : Promise.resolve(null), like: likeIt(kind, id, asker).catch(() => []),
			more: moreAbout(item, asker), run: runOfItem(item), only: false, imdb: byImdb(imdb), rotten: imdb ? rotten : Promise.all([byImdbLater(kind, id), rotten]).then((both) => both.flat())
		};
	}
	if (!seerrReady()) error(404, 'We couldn’t find that title. It may have been removed.');
	const here = inLibrary(slug.kind, slug.id, sections);
	if (here) redirect(303, `/title/${here.key}`);
	const { title: t, details: d, more } = await outside(slug.kind, slug.id, asker);
	const status = titleStatus(t, sections);
	const open = slug.kind === 'movie' ? status.state === 'none' : more.request !== '';
	return {
		bell: await bellOf(user, slug.kind, slug.id, sections), slug: params.key,
		leaves: null, genre: d.genres?.[0]?.name ?? '', genres: genreLinks(slug.kind, d),
		item: {
			key: params.key, title: t.title, note: '', summary: t.summary, poster: t.poster, backdrop: t.backdrop,
			meta: [slug.kind === 'movie' ? 'Movie' : 'Show', t.year, d.genres?.[0]?.name, slug.kind === 'movie' ? runtime((d.runtime ?? 0) * 60_000) : seasonsOf(d) ? plural(seasonsOf(d), 'season') : ''].filter(Boolean).join(' · ')
		},
		series: slug.kind === 'movie' ? seriesRow(slug.id, asker).catch(() => null) : Promise.resolve(null), like: likeIt(slug.kind, slug.id, asker).catch(() => []),
		play: '', trailer: findTrailer(t.title, t.year), status,
		request: open && asker.may[slug.kind] ? params.key : '',
		asked: more.asked, show: slug.kind === 'tv', canReport: false, reported: false,
		cancel: cancellable(slug.kind, slug.id, asker, decides), parts: partsOf(slug.kind, slug.id, asker, t.date),
		note: status.state !== 'none' ? '' : asker.problem === 'unmatched' ? 'Requests aren’t set up for your account yet. Ask the person who runs this site to link it.' : asker.problem === 'down' ? 'Requests aren’t working right now. Please try again in a few minutes.' : asker.may[slug.kind] ? '' : 'Your account isn’t allowed to request this.',
		more: Promise.resolve(more), run: more.run, only: false, imdb: byImdb((slug.kind === 'movie' ? d.imdbId : d.externalIds?.imdbId) ?? ''), rotten: byRotten(slug.kind, slug.id)
	};
};

export const actions: Actions = {
	request: requestActions.request,
	cancel: requestActions.cancel,
	remind: requestActions.remind,
	report: async ({ request, params, locals }) => {
		const [data, { sections }] = await Promise.all([request.formData(), sectionsFor(locals.user!)]);
		const said = { about: 'report', ...report(locals.user!, params.key, sections, data) };
		return said.ok ? said : fail(400, said);
	}
};
