import { error, fail, type RequestEvent } from '@sveltejs/kit';
import type { BlockedCard, Cancel, Extras, Found, Left, AskedPart, Place, Rating, RequestCard, Run, SeriesList, SessionUser, Status, Who } from '#lib/types.ts';
import { toCard } from './cards.js';
import { audit, getSetting, setSetting } from './db.js';
import { agreeWithSeerr, rulesFor, standing as standsFor, takeMovie, takeSeasons, used } from './rules.js';
import { sawAccount, soonAccount } from './seerr-accounts.js';
import { anyoneHears, tellThose } from './push.js';
import { listeners, tellCancelled } from './request-news.js';
import { aimOf } from './services/aims.js';
import { ruleOf } from './services/permissions.js';
import { text } from './form.js';
import { faceAddress } from './images.js';
import { fameOf, imdbRating } from './known.js';
import { normalise, plural } from './text.js';
import { inTurn } from './turns.js';
import {
	accountFor, accountName, allowAgain, allRequests, ask, asOne, away, block, blockedTitles, isBlocked, isDeclined, decide, describe, furthest, inLibrary, isGone, isOpen, isPending, isReady, knowSeries, notInYet, longDate, mayRequest, placeInSeries, quotas, series, titlesLike, qualitiesFor, refreshAfterChange, removeRequests, requestsStatus, rottenTomatoes, notOutYet, picture, requestsFor, seasonsRequested, seerrReady, takeBack, streamsOf, titleDetails, titleStatus, tmdbId, toTitle,
	type Account, type Company, type Details, type Kind, type Outcome, type Request, type Title
} from './services/seerr.js';
import { ServiceError } from './services/http.js';
import { askEpisodes, decideEpisodes, episodesReady, episodesToAsk, takeBackEpisodes } from './services/episodes.js';
import { canStop, stop } from './services/gone.js';
import { runOf } from './services/running.js';
import { learnSeasons, runOfItem } from './services/seasons.js';
import { details, libraryKnown, playUrl, sectionsFor, type Item } from './services/media.js';
import { isLanding } from './landing.js';
import { daysWaiting, remindedOn, setReminded, waitsFor } from './reminders.js';

/** Who a person is to Seerr, and why not when they can't request. */
export interface Asker { account: Account | null; problem: '' | 'off' | 'down' | 'unmatched'; may: Record<Kind, boolean>; /** What they may see of the library. */ sections: string[] }

export async function askerFor(user: SessionUser): Promise<Asker> {
	const { sections } = await sectionsFor(user);
	if (!seerrReady()) return { account: null, problem: 'off', may: { movie: false, tv: false }, sections };
	try {
		const account = (await accountFor(user)) ?? ((await soonAccount(user)) ? await accountFor(user) : null);
		if (account) sawAccount(user.id);
		const rules = rulesFor(user);
		// Seerr may not have been told yet, or can't be for its own admins, so it is checked here as well.
		const may = (kind: Kind) => {
			const { leave } = ruleOf(rules, kind);
			return leave === 'seerr' ? mayRequest(account, kind) : account !== null && leave !== 'no';
		};
		return { account, problem: account ? '' : 'unmatched', may: { movie: may('movie'), tv: may('tv') }, sections };
	} catch {
		return { account: null, problem: 'down', may: { movie: false, tv: false }, sections };
	}
}

/** Whether a show goes on, when that is known. */
export const runFor = (kind: Kind, id: number | null): Run | '' => (kind === 'tv' && runOf(id)) || '';
const READY: Status = { state: 'ready', step: 4, text: 'Ready to watch', percent: null };

export const fromLibrary = (item: Item): Found => ({ ...toCard(item), href: `/title/${item.key}`, status: READY, play: playUrl(item.key), request: '', run: runOfItem(item) });

/** Seerr falls back to an email address for whoever has no name there, and that is not for everyone to see. */
export const nameOf = (r: Request) => (r.requestedBy.displayName ?? '').split('@')[0] || 'someone';

/** "Dana (season 1) and you (season 3)". Whoever asked first comes first. */
function whoAsked(all: Request[], asker: Asker, always = false): string {
	const people = new Map<number, Request[]>();
	for (const r of [...all].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id)) people.set(r.requestedBy.id, [...(people.get(r.requestedBy.id) ?? []), r]);
	const names = [...people].map(([id, theirs]) => {
		const which = part(theirs).toLowerCase();
		return `${id === asker.account?.id ? 'you' : nameOf(theirs[0])}${(always || people.size > 1) && which ? ` (${which})` : ''}`;
	});
	return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '');
}
export const askedBy = (kind: Kind, id: number | null, asker: Asker) => (id === null ? '' : whoAsked(requestsFor(kind, id).filter(isActive), asker, true));

/** Looking for one in the library takes a moment, so for many at once `item` says what was found. */
export function fromTitle(t: Title, asker: Asker, sections: string[], item: Item | null | undefined = inLibrary(t.kind, t.id, sections)): Found {
	if (item) return fromLibrary(item);
	const status = titleStatus(t, sections);
	const slug = `${t.kind}-${t.id}`;
	return {
		key: slug, title: t.title, note: '', summary: t.summary, poster: t.poster, backdrop: t.backdrop,
		meta: [t.kind === 'movie' ? 'Movie' : 'Show', t.year].filter(Boolean).join(' · '),
		href: `/title/${slug}`, status, play: '',
		request: t.kind === 'movie' && status.state === 'none' && asker.may.movie ? slug : '',
		seasons: t.kind === 'tv' && status.state === 'none' && asker.may.tv ? slug : '',
		asked: askedBy(t.kind, t.id, asker), run: runFor(t.kind, t.id)
	};
}

// ---- Seasons.

export interface SeasonRow {
	number: number;
	name: string;
	episodes: number;
	url: string;
	status: Status | null;
	canRequest: boolean;
	/** Whether some of its episodes can be asked for. */
	pick: boolean;
	/** Seerr counts it as on its way, and it isn't. Seerr would refuse it, so it's asked for here, episode by episode. */
	own?: boolean;
	/** When it came out. Empty while it hasn't. */
	year?: string;
}

/** What Plex has, joined with what exists and what is on its way. */
export function joinSeasons(have: { number: number; name: string; episodes: number; url: string }[], known: Details | null, onTheWay: Map<number, Status>, may: boolean, away: () => Status): SeasonRow[] {
	const states = new Map(known?.mediaInfo?.seasons?.map((s) => [s.seasonNumber, s.status]));
	const single = may && episodesReady();
	const aim = known?.mediaInfo ? aimOf('tv', known.mediaInfo) : null;
	const rows: SeasonRow[] = have.map((s) => ({ ...s, status: null, canRequest: false, pick: single && s.number > 0 && (known?.seasons?.find((k) => k.seasonNumber === s.number)?.episodeCount ?? 0) > s.episodes }));
	for (const s of known?.seasons ?? []) {
		if (s.seasonNumber < 1 || s.episodeCount < 1 || have.some((h) => h.number === s.seasonNumber)) continue;
		const coming = onTheWay.get(s.seasonNumber);
		const elsewhere = states.get(s.seasonNumber) === 5 || states.get(s.seasonNumber) === 4;
		// Seerr only knows that it's marked in Sonarr.
		const stands = states.get(s.seasonNumber) === 3 ? aim?.season(s.seasonNumber) : undefined;
		const rests = stands === 'off' || (stands === 'coming' && !!s.airDate && !notOutYet(s.airDate));
		const own = !coming && rests;
		const status: Status =
			coming ??
			(elsewhere
				? away()
				: states.get(s.seasonNumber) === 2 ? { state: 'waiting', step: 1, text: 'Waiting for approval', percent: null }
				: states.get(s.seasonNumber) === 3 && !rests
					? stands === 'coming' ? { state: 'approved', step: 2, text: aim!.dateOf(s.seasonNumber) ? `Approved. It comes out ${longDate(aim!.dateOf(s.seasonNumber))}` : 'Approved. It isn’t out yet', percent: null } : { state: 'approved', step: 2, text: 'Approved', percent: null }
					: { state: 'none', step: 0, ...(s.airDate && notOutYet(s.airDate) ? { text: 'Not out yet', soon: true } : { text: 'Not in the library' }), percent: null });
		rows.push({ number: s.seasonNumber, name: `Season ${s.seasonNumber}`, episodes: s.episodeCount, url: '', status, canRequest: status.state === 'none' && (own ? single && !notOutYet(s.airDate ?? '') : may), pick: single && status.state === 'none', ...(own && { own }), year: s.airDate && !notOutYet(s.airDate) ? s.airDate.slice(0, 4) : '' });
	}
	return rows.sort((a, b) => (a.number < 1 ? 1e6 : a.number) - (b.number < 1 ? 1e6 : b.number));
}

export interface More {
	/** The line under the title, once more is known. */
	meta: string;
	/** Who asked for what is still on its way. */
	asked: string;
	cast: Who[];
	/** With the page of each. */
	genres: GenreLink[];
	/** The director, the producer and the studio, or what a show has instead. */
	made: Who[];
	seasons: SeasonRow[];
	/** Keys of YouTube. */
	trailers: string[];
	run: Run | '';
	/** The number to request more seasons with, empty when that isn't possible. */
	request: string;
	/** The same for single episodes. */
	single: string;
	/** Where it's streaming. */
	streams: { name: string; logo: string }[];
}

export interface GenreLink { name: string; href: string }
export const genreLinks = (kind: Kind, d: Details | null): GenreLink[] => (d?.genres ?? []).filter((g) => g.id).slice(0, 3).map((g) => ({ name: g.name, href: `/browse/popular?kind=${kind}&genre=${g.id}` }));

/** What YouTube calls the trailers, the likeliest first. Some can't be played on other sites, so there are a few to try. */
const trailersOf = (d: Details | null): string[] => {
	const rank = (v: { type?: string; name?: string }) => (v.type === 'Trailer' ? 0 : 10) + (/audio descri|sign language|\bASL\b/i.test(v.name ?? '') ? 5 : 0) + (/official/i.test(v.name ?? '') ? 0 : 1);
	const all = (d?.relatedVideos ?? []).filter((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser') && /^[\w-]{1,20}$/.test(v.key ?? ''));
	return [...new Set(all.toSorted((a, b) => rank(a) - rank(b)).map((v) => v.key!))].slice(0, 3);
};
/** The same for the preview, which shows before somebody goes to the page. */
export async function extrasFor(kind: Kind, id: number | null): Promise<Extras> {
	const d = id && seerrReady() ? await titleDetails(kind, id).catch(() => null) : null;
	return { trailers: trailersOf(d), run: runFor(kind, id), year: (d?.releaseDate || d?.firstAirDate || '').slice(0, 4), series: kind === 'movie' && id && d ? await placeOfMovie(id) : null };
}

// ---- Movies that belong together, and others like it.

async function placeOfMovie(id: number): Promise<Place | null> {
	await knowSeries([id], 8000);
	return placeInSeries(id) ?? null;
}
/** The series of a movie with a poster for each, this one included. */
export async function seriesRow(id: number | null, asker: Asker): Promise<{ place: Place; cards: Found[] } | null> {
	const place = id && seerrReady() ? await placeOfMovie(id) : null;
	if (!place) return null;
	return { place, cards: (await series(place.id)).titles.map((t) => fromTitle(t, asker, asker.sections)) };
}
/** The page of a series. */
export async function wholeSeries(id: number, asker: Asker) {
	if (!seerrReady()) throw new ServiceError('Seerr isn’t connected.');
	const { titles, ...s } = await series(id);
	return { ...s, backdrop: s.backdrop || (titles.find((t) => t.backdrop)?.backdrop ?? ''), cards: titles.map((t) => fromTitle(t, asker, asker.sections)), titles };
}
/** What people who like it also like. */
export async function likeIt(kind: Kind, id: number | null, asker: Asker): Promise<Found[]> {
	if (!id || !seerrReady()) return [];
	return (await titlesLike(kind, id)).slice(0, 20).map((t) => fromTitle(t, asker, asker.sections));
}

/** How many somebody can still ask for. Seerr says no beyond the first, and beyond the second an admin has to look at it. */
export async function leftFor(user: SessionUser, asker: Asker, kind: Kind): Promise<{ left: Left | null; sure: Left | null }> {
	if (!asker.account) return { left: null, sure: null };
	const day = 86_400_000;
	const q = (await quotas(asker.account.id))[kind];
	const rules = rulesFor(user);
	const { most } = ruleOf(rules, kind);
	// Room comes back when the oldest one that counts is old enough.
	const since = Date.now() - (q?.days ?? 0) * day;
	const oldest = own(asker).filter((r) => r.type === kind && r.status !== 3 && Date.parse(r.createdAt) > since).map((r) => Date.parse(r.createdAt)).sort((a, b) => a - b)[0];
	return {
		left: q?.limit ? { most: q.limit, left: q.remaining ?? 0, days: q.days ?? 0, next: q.days && oldest ? longDate(new Date(oldest + q.days * day).toISOString()) : '' } : null,
		sure: most && standsFor(user, asker.account, kind).itself ? { most, left: Math.max(0, most - used(user.id, kind, rules.days)), days: rules.days, next: '' } : null
	};
}
/** What the front page of Settings says about somebody's requests. */
export async function tally(user: SessionUser) {
	const asker = await askerFor(user);
	if (!asker.account) return null;
	const all = own(asker);
	const now = new Date();
	const [movie, tv] = await Promise.all((['movie', 'tv'] as const).map(async (kind) => (asker.may[kind] ? leftFor(user, asker, kind) : null)));
	return { total: all.length, month: all.filter((r) => { const d = new Date(r.createdAt); return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth(); }).length, movie, tv };
}
export async function seriesFor(id: number, user: SessionUser, asker: Asker): Promise<SeriesList> {
	const [{ name, titles }, room] = await Promise.all([series(id), leftFor(user, asker, 'movie').catch(() => ({ left: null, sure: null }))]);
	return {
		name, ...room, movies: titles.map((t) => {
			const f = fromTitle(t, asker, asker.sections);
			return { key: `movie-${t.id}`, title: t.title, year: t.year, poster: t.poster, status: f.status, canRequest: f.request !== '', soon: !t.date || notOutYet(t.date) };
		})
	};
}

const pageOf = (id?: number) => (id ? `/person/${id}` : '');
/** "Director and producer". */
export const together = (jobs: string[]) => jobs.map((j, i) => (i ? j[0].toLowerCase() + j.slice(1) : j)).join(' and ');

/** Who made it: two of each at most, and whoever did more than one thing only once. */
function madeBy(d: Details | null, kind: Kind): Who[] {
	const people = new Map<number, Who & { jobs: string[] }>();
	const add = (job: string, list: { id?: number; name: string; photo?: string | null }[]) => {
		for (const { id, name, photo } of list.filter((p, i, all) => p.id && all.findIndex((q) => q.id === p.id) === i).slice(0, 2)) {
			const one = people.get(id!) ?? { name, role: '', photo: picture('face', photo), fame: fameOf(id), href: pageOf(id), jobs: [] };
			one.jobs.push(job);
			people.set(id!, one);
		}
	};
	const crew = (job: string) => (d?.credits?.crew ?? []).filter((c) => c.job === job).map((c) => ({ ...c, photo: c.profilePath }));
	if (kind === 'tv') add('Creator', (d?.createdBy ?? []).map((c) => ({ ...c, photo: c.profile_path })));
	else add('Director', crew('Director'));
	add('Producer', crew('Producer').length ? crew('Producer') : crew('Executive Producer'));
	const studio = (role: string, at: string, list: Company[] = [], most: number): Who[] => list.slice(0, most).map((c) => ({ name: c.name, role, photo: picture('logo', c.logoPath), fame: '', href: `/studio/${at}${c.id}`, studio: true }));
	return [
		...[...people.values()].map(({ jobs, ...who }) => ({ ...who, role: together(jobs) })),
		...(kind === 'tv' ? studio('Network', 'tv-', d?.networks, 1) : []), ...studio('Studio', '', d?.productionCompanies, kind === 'tv' ? 1 : 2)
	];
}

/** Seerr can also block by keywords. */
const isBlockedBySeerr = (d: Details) => toTitle(d, 'tv').media?.status === 6;
/** For a season or an episode that is there, and that this person doesn't see. */
const missing = (id: number, d: Details, asker: Asker) => away(toTitle(d, 'tv'), asker.sections);

/** The slower parts of a library title. Each source may fail without taking the others down. */
export async function moreAbout(item: Item, asker: Asker): Promise<More> {
	const kind: Kind = item.type === 'movie' ? 'movie' : 'tv';
	const id = tmdbId(item.guids);
	const [own, known, no] = await Promise.all([
		details(item).catch(() => null),
		id && seerrReady() ? titleDetails(kind, id).catch(() => null) : null,
		id && kind === 'tv' && seerrReady() ? isBlocked(kind, id) : false
	]);
	// TMDB's photos, like the posters, and the server's own for people that Seerr doesn't name.
	const people = new Map((known?.credits?.cast ?? []).map((c) => [normalise(c.name), c]));
	const cast = (own?.cast ?? []).map((c) => {
		const same = people.get(normalise(c.name));
		return { ...c, photo: picture('face', same?.profilePath) || faceAddress(c.photo), fame: fameOf(same?.id), href: pageOf(same?.id) };
	});
	// Without Plex's own list every season would look missing, so nothing is offered then.
	const seasons = kind === 'tv' && own ? joinSeasons(own.seasons, known, id ? seasonsRequested(id) : new Map(), asker.may.tv && !no, () => missing(id!, known!, asker)) : [];
	if (kind === 'tv' && id && known) learnSeasons(id, known);
	return { streams: await streamsOf(known), genres: genreLinks(kind, known), meta: toCard(item).meta, asked: askedBy(kind, id, asker), cast, made: madeBy(known, kind), seasons, trailers: trailersOf(known), run: runOfItem(item), request: seasons.some((s) => s.canRequest) ? `tv-${id}` : '', single: seasons.some((s) => s.pick) ? `tv-${id}` : '' };
}

/** By IMDb, which is known right away. */
export function byImdb(id = ''): Rating[] {
	const rating = imdbRating(id);
	return rating ? [{ name: 'IMDb', value: rating.toFixed(1), href: `https://www.imdb.com/title/${id}/` }] : [];
}
export const imdbId = (guids: string) => guids.match(/(?:^| )imdb:\/\/(tt\d+)/)?.[1];
/** For a title the server knows only by its TMDB number. Seerr knows the other one. */
export const byImdbLater = (kind: Kind, id: number | null): Promise<Rating[]> =>
	id && seerrReady() ? titleDetails(kind, id).then((d) => byImdb((kind === 'movie' ? d.imdbId : d.externalIds?.imdbId) ?? ''), () => []) : Promise.resolve([]);
/** By Rotten Tomatoes, which Seerr has to look up. */
export const byRotten = (kind: Kind, id: number | null): Promise<Rating[]> => (id && seerrReady() ? rottenTomatoes(kind, id).catch(() => []) : Promise.resolve([]));

export async function outside(kind: Kind, id: number, asker: Asker): Promise<{ title: Title; details: Details; more: More }> {
	const [d, no] = await Promise.all([
		titleDetails(kind, id).catch(() => error(502, 'We can’t look that title up right now. Please try again in a few minutes.')),
		kind === 'tv' && isBlocked(kind, id)
	]);
	const seasons = kind === 'tv' ? joinSeasons([], d, seasonsRequested(id), asker.may.tv && !no && !isBlockedBySeerr(d), () => missing(id, d, asker)) : [];
	return {
		title: toTitle(d, kind), details: d,
		more: {
			streams: await streamsOf(d), genres: genreLinks(kind, d), meta: '', asked: askedBy(kind, id, asker),
			cast: (d.credits?.cast ?? []).map((c) => ({ name: c.name, role: c.character ?? '', photo: picture('face', c.profilePath), fame: fameOf(c.id), href: pageOf(c.id) })), made: madeBy(d, kind),
			seasons, trailers: trailersOf(d), run: runFor(kind, id), request: seasons.some((s) => s.canRequest) ? `tv-${id}` : '', single: seasons.some((s) => s.pick) ? `tv-${id}` : ''
		}
	};
}

// ---- Request cards.

const few = (one: string, n: number[]) => (n.length === 1 ? `${one} ${n[0]}` : n.length < 4 ? `${one}s ${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : `${n.length} ${one.toLowerCase()}s`);
const once = (list: number[]) => [...new Set(list)].sort((a, b) => a - b);
/** "Seasons 1 and 2", or "Season 1, episode 3". */
export const partOf = (r: Request) => part([r]);
function part(list: Request[]): string {
	const seasonsIn = (some: Request[]) => once(some.flatMap((r) => (r.seasons ?? []).map((s) => s.seasonNumber)));
	const whole = seasonsIn(list.filter((r) => !r.episodes));
	const some = list.filter((r) => r.episodes);
	return [
		...(whole.length ? [few('Season', whole)] : []),
		...seasonsIn(some).map((n) => `Season ${n}, ${few('episode', once(some.filter((r) => r.seasons![0].seasonNumber === n).flatMap((r) => r.episodes!)))}`)
	].join(' · ');
}

/** What a request says in a list, the same as the page of its title. */
function standing(r: Request, t: Title, plays: boolean, mine: boolean, sections: string[]): Status {
	const status = describe(r, t.date);
	if (status.state !== 'ready') return status;
	if (isLanding(r)) return notInYet();
	if (plays || !libraryKnown()) return status;
	const there = away(t, sections);
	// It may be in a part of the library that isn't shared with this person.
	return there.state === 'approved' ? there : mine ? status : { ...status, text: 'In the library' };
}

export async function cards(list: Request[], asker: Asker, sections: string[], decides: boolean): Promise<RequestCard[]> {
	const made = await Promise.all(
		list.map(async (r) => {
			const d = await titleDetails(r.type, r.media.tmdbId).catch(() => null);
			if (!d) return null;
			const t = toTitle(d, r.type);
			const item = inLibrary(r.type, t.id, sections);
			const deciding = decides && isPending(r);
			// For single episodes the quality is that of the show.
			const q = deciding && !r.episodes ? await qualitiesFor(r).catch(() => null) : null;
			return {
				id: r.id, href: `/title/${item?.key ?? `${r.type}-${t.id}`}`, title: t.title, poster: t.poster, part: partOf(r),
				who: r.requestedBy.id === asker.account?.id ? 'you' : nameOf(r),
				status: standing(r, t, item !== undefined, r.requestedBy.id === asker.account?.id, sections),
				waits: !decides && isPending(r) && r.requestedBy.id === asker.account?.id ? waitsFor(r) : null, reminded: deciding ? remindedOn(r) : '',
				canStop: deciding ? slugOf(r) : '', hears: false,
				canCancel: r.requestedBy.id === asker.account?.id && canStop(r), started: !isPending(r),
				canDecide: deciding, seasons: deciding && r.type === 'tv' && !r.episodes && (r.seasons?.length ?? 0) > 1 ? once(r.seasons!.map((s) => s.seasonNumber)) : [], qualities: q?.list ?? [], usual: q?.list.find((x) => x.id === (r.profileId || q.usual))?.name ?? '',
				canRetry: decides && r.status === 4
			};
		})
	);
	return made.filter((c) => c !== null);
}

export const isActive = (r: Request) => isOpen(r) && !isReady(r);
/** Somebody is still waiting for it, if only for Plex or Jellyfin. */
export const isAwaited = (r: Request) => isActive(r) || isLanding(r);

/** One card per title that someone is still waiting for, with everyone who asked for it. */
export async function activeCards(asker: Asker, sections: string[], admin: boolean, most: number): Promise<{ list: RequestCard[]; total: number }> {
	const titles = new Map<string, Request[]>();
	for (const r of allRequests().filter(isAwaited)) {
		// Some seasons can be on their way while the others still wait.
		const key = `${slugOf(r)}${r.type === 'tv' && isPending(r) ? ' waits' : ''}`;
		titles.set(key, [...(titles.get(key) ?? []), r]);
	}
	const groups = [...titles.values()]
		// Those are right above, with their buttons.
		.filter((all) => !admin || !all.every(isPending))
		.map((all) => all.map((r) => ({ r, status: isLanding(r) ? { ...notInYet(), state: 'downloading' as const } : describe(r) })).sort((a, b) => furthest(a.status, b.status)))
		.sort((a, b) => furthest(a[0].status, b[0].status) || Date.parse(b[0].r.createdAt) - Date.parse(a[0].r.createdAt) || b[0].r.id - a[0].r.id);
	const made = await cards(groups.slice(0, most).map((g) => g[0].r), asker, sections, admin);
	const hear = admin ? await listeners() : new Set<number>();
	const list = made.map((card) => {
		const all = groups.find((g) => g[0].r.id === card.id)!.map((g) => g.r);
		// Cancelling is for the whole title.
		const whole = allRequests().filter((r) => isAwaited(r) && slugOf(r) === slugOf(all[0]));
		const alone = new Set(all.map((r) => r.requestedBy.id)).size === 1;
		return { ...card, part: alone ? part(all) : '', who: whoAsked(all, asker), canCancel: false, canDecide: false, canStop: admin && whole.every(canStop) ? slugOf(all[0]) : '', hears: whole.every((r) => hear.has(r.requestedBy.id)) };
	});
	return { list, total: groups.length };
}

const slugOf = (r: Request) => `${r.type}-${r.media.tmdbId}`;

/** What was blocked here or in Seerr, the newest first. */
export async function blockedCards(asker: Asker): Promise<{ list: BlockedCard[]; total: number }> {
	const all = (await blockedTitles()).toSorted((a, b) => b.at - a.at);
	const names = blockers();
	const list = await Promise.all(all.slice(0, 100).map(async (b) => {
		const d = await titleDetails(b.kind, b.id).catch(() => null);
		const t = d && toTitle(d, b.kind);
		const slug = `${b.kind}-${b.id}`;
		const who = names[slug] ?? (b.by && b.by.id === asker.account?.id ? 'you' : b.by?.name);
		return { slug, title: t?.title || b.title || 'Untitled', poster: t?.poster ?? '', line: `Blocked${who ? ` by ${who}` : ''}${b.at ? ` on ${longDate(new Date(b.at).toLocaleDateString('en-CA'))}` : ''}` };
	}));
	return { list, total: all.length };
}
/** Seerr needs an account for it. Without one of their own, this site remembers who it was. */
const blockers = () => JSON.parse(getSetting('blocked_by') || '{}') as Record<string, string>;
function setBlocker(slug: string, name: string) {
	const { [slug]: _, ...others } = blockers();
	setSetting('blocked_by', JSON.stringify(name ? { ...others, [slug]: name } : others));
}

/** The newest first. */
export const own = (asker: Asker) => (asker.account ? allRequests().filter((r) => r.requestedBy.id === asker.account!.id).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id) : []);

// ---- Actions, shared by every page with a button.

const readTitle = (value: string): { kind: Kind; id: number } | null => {
	const m = value.match(/^(movie|tv)-(\d{1,9})$/);
	return m ? { kind: m[1] as Kind, id: Number(m[2]) } : null;
};
export const parseSlug = readTitle;

const PARTLY = 'Requested. Some of it is waiting for approval.';
/** Every episode of a season that is out. */
const ALL = -1;
/** Asks for episodes, by season and number. What may be asked for is worked out again, as for seasons. `none` when it was all asked for already. */
async function requestEpisodes(user: SessionUser, asker: Asker, id: number, picked: [season: number, episode: number][]): Promise<Outcome & { approved?: boolean; none?: boolean }> {
	const { sections } = await sectionsFor(user);
	const item = inLibrary('tv', id, sections);
	const rows = (item ? await moreAbout(item, asker) : (await outside('tv', id, asker)).more).seasons;
	const done: (Outcome & { approved: boolean; none?: boolean })[] = [];
	try {
		for (const season of once(picked.map(([s]) => s))) {
			if (!rows.find((s) => s.number === season)?.pick) continue;
			const open = (await episodesToAsk(id, season, sections)).filter((e) => e.canRequest && picked.some(([s, n]) => s === season && (n === ALL || n === e.number)));
			if (!open.length) continue;
			const result = await askEpisodes(user, asker.account!, id, season, open, picked.some(([s, n]) => s === season && n === ALL));
			if (result.approved) audit(user.name, `Got ${plural(open.length, 'episode')} approved automatically`);
			done.push(result);
		}
	} catch (e) {
		console.error('A request for episodes failed:', e instanceof Error ? e.message : e);
		if (!done.some((r) => r.ok)) return { ok: false, message: e instanceof ServiceError && /limit/.test(e.message) ? e.message : 'Requests aren’t working right now. Please try again in a few minutes.' };
	}
	// What waits is what somebody has to know.
	if (done.some((r) => r.ok && r.approved) && done.some((r) => r.ok && !r.approved)) return { ok: true, approved: false, message: PARTLY };
	return done.find((r) => r.ok && !r.approved) ?? done.find((r) => r.ok) ?? done[0] ?? { ok: false, none: true, message: 'There’s nothing left to request here.' };
}

/** Whether this app decides about these requests, and not Seerr alone. */
const ruled = (user: SessionUser, kind: Kind) => {
	const { leave, held } = ruleOf(rulesFor(user), kind);
	return leave !== 'seerr' || held;
};

/** Several movies of a series, one after the other, until one of them can't be asked for. */
async function requestMovies(user: SessionUser, asker: Asker, slug: string, picked: string[]) {
	const no = (message: string) => fail(400, { slug, ok: false, message });
	const ids = [...new Set(picked)].map((p) => parseSlug(p));
	if (!ids.length || ids.length > 60 || ids.some((t) => t?.kind !== 'movie')) return no('That didn’t work. Reload the page and try again.');
	if (!asker.account) return no(asker.problem === 'unmatched' ? 'Requests aren’t set up for your account yet.' : 'Requests aren’t working right now. Please try again in a few minutes.');
	if (!asker.may.movie) return no('Your account isn’t allowed to request movies.');
	const { itself, held } = standsFor(user, asker.account, 'movie');
	if (ruled(user, 'movie') && (await agreeWithSeerr(asker.account.id).catch(() => ({ failed: 1 }))).failed) return no('Requests aren’t working right now. Please try again in a few minutes.');
	let [done, waits, problem] = [0, 0, ''];
	const skipped: { id: number; message: string; taken?: boolean }[] = [];
	const account = asker.account;
	const start = Date.now();
	await asOne(async () => {
		for (const t of ids) {
			// A proxy in between gives up after a while.
			if (Date.now() - start > 60_000) return void (problem = 'That took long, so please request the rest again.');
			if (inLibrary('movie', t!.id, asker.sections) || requestsFor('movie', t!.id).some(isActive)) continue;
			const room = itself && held ? takeMovie(user) : null;
			const result = await ask(account, 'movie', t!.id, [], room !== null || user.role === 'admin', true);
			if (!result.approved) room?.release();
			else if (room) audit(user.name, 'Got a movie approved automatically');
			if (!result.ok) {
				if (result.skip) {
					skipped.push({ id: t!.id, ...result });
					continue;
				}
				problem = result.message;
				break;
			}
			done++;
			if (!result.approved) waits++;
		}
	});
	if (!done) return no(problem || skipped[0]?.message || 'There’s nothing left to request here.');
	// What somebody else asked for in the meantime is on its way, so only the others need words.
	const refused = skipped.filter((s) => !s.taken);
	if (!problem && refused.length) {
		const names = new Map((await series(Number(slug.split('-').at(-1))).catch(() => null))?.titles.map((t) => [t.id, t.title]));
		problem = refused.length > 1 ? `${refused.length} others can’t be requested.` : `${names.get(refused[0].id) ?? 'One of them'} can’t be requested.`;
	}
	const what = `Requested ${plural(done, 'movie')}.`;
	return { slug, ok: true, message: problem ? `${what} ${problem}` : waits ? `${what} ${waits === done ? (done === 1 ? 'It’s' : 'They’re') : `${waits} of them ${waits === 1 ? 'is' : 'are'}`} waiting for approval.` : what };
}

/** Who approved or declined a request here. */
export const decidedBy = new Map<number, string>();
/** When only some seasons of it were approved here: which ones. */
export const approvedOnly = new Map<number, number[]>();
export function seasonNames(n: number[]): string {
	const real = n.filter(Boolean);
	if (real.length === n.length) return few('Season', n);
	return real.length ? `${few('Season', real)} and the specials` : 'The specials';
}

export const requestActions = {
	request: async ({ request, locals }: RequestEvent) => {
		const data = await request.formData();
		const slug = text(data, 'title');
		const t = readTitle(slug);
		/** Set once a part was asked for, so nobody thinks that nothing was. */
		let some = '';
		const no = (message: string) => fail(400, { slug, ok: false, message: some + message });
		const SOME = 'Only a part of it was requested. ';
		if (data.has('movie')) return requestMovies(locals.user!, await askerFor(locals.user!), slug, data.getAll('movie').map(String));
		if (!t) return no('That didn’t work. Reload the page and try again.');
		const asker = await askerFor(locals.user!);
		if (!asker.account) return no(asker.problem === 'unmatched' ? 'Requests aren’t set up for your account yet.' : 'Requests aren’t working right now. Please try again in a few minutes.');
		if (!asker.may[t.kind]) return no(`Your account isn’t allowed to request ${t.kind === 'movie' ? 'movies' : 'shows'}.`);
		let seasons: number[] = [];
		let waits = false;
		const single = data.getAll('episode').map((e) => String(e).match(/^(\d{1,4})-(\d{1,5})$/));
		if (single.length) {
			if (t.kind !== 'tv' || single.length > 2000 || single.includes(null)) return no('That didn’t work. Reload the page and try again.');
			const result = await requestEpisodes(locals.user!, asker, t.id, single.map((m) => [Number(m![1]), Number(m![2])]));
			if (!data.has('season') || (!result.ok && !result.none)) return result.ok ? { slug, ...result } : no(result.message);
			if (result.ok) some = SOME;
		}
		if (t.kind === 'tv') {
			// Worked out here again, so a stale page can't ask for seasons that are already here.
			const { sections } = await sectionsFor(locals.user!);
			const item = inLibrary('tv', t.id, sections);
			const more = item ? await moreAbout(item, asker) : (await outside('tv', t.id, asker)).more;
			const open = more.seasons.filter((s) => s.canRequest).map((s) => s.number);
			const picked = data.getAll('season').map(Number);
			seasons = picked.length ? open.filter((n) => picked.includes(n)) : open;
			if (!seasons.length) return no('There’s nothing left to request here.');
			const own = more.seasons.filter((s) => s.own && seasons.includes(s.number)).map((s) => s.number);
			if (own.length) {
				const result = await requestEpisodes(locals.user!, asker, t.id, own.map((n) => [n, ALL]));
				seasons = seasons.filter((n) => !own.includes(n));
				if (!seasons.length || (!result.ok && !result.none)) return result.ok ? { slug, ...result } : no(result.message);
				if (result.ok) [some, waits] = [SOME, !result.approved];
			}
		}
		const user = locals.user!;
		const account = asker.account;
		const { itself, held } = standsFor(user, account, t.kind);
		// Seerr decides for itself unless it was told otherwise, so without this a limit could be passed.
		if (ruled(user, t.kind) && (await agreeWithSeerr(account.id).catch(() => ({ failed: 1 }))).failed) return no('Requests aren’t working right now. Please try again in a few minutes.');
		const room = !itself || !held ? null : t.kind === 'movie' ? takeMovie(user) : takeSeasons(user, t.id, seasons);
		const fit: number[] = room && 'fit' in room ? (room.fit as number[]) : seasons;
		const rest = seasons.filter((n) => !fit.includes(n));
		const result = await asOne(async () => {
			const first = await ask(account, t.kind, t.id, fit, room !== null || user.role === 'admin', true);
			if (!first.approved) room?.release();
			else if (room) audit(user.name, `Got ${t.kind === 'tv' ? plural(fit.length, 'season') : 'a movie'} approved automatically`);
			if (!rest.length || !first.ok) return first;
			const second = await ask(account, 'tv', t.id, rest, false, true);
			if (!second.ok) return { ...first, message: `${SOME}${second.message}` };
			if (!first.approved) return second;
			return { ...first, message: `${few('Season', fit)} ${fit.length === 1 ? 'is' : 'are'} approved. ${rest.length > 3 ? 'The others wait' : `${few('Season', rest)} ${rest.length === 1 ? 'waits' : 'wait'}`} for approval.` };
		});
		if (result.ok && !result.approved && itself && held && !room) result.message = 'Requested. It’s more than can be approved automatically right now, so it’s waiting for approval.';
		if (result.ok && result.approved && waits) result.message = PARTLY;
		return result.ok ? { slug, ...result } : no(result.message);
	},
	cancel: async ({ request, locals }: RequestEvent) => {
		const id = Number(text(await request.formData(), 'id'));
		const { account } = await askerFor(locals.user!);
		const result = account ? await cancel(account, id, locals.user!) : { ok: false, message: 'Requests aren’t working right now.' };
		return result.ok ? { slug: String(id), ...result } : fail(400, { slug: String(id), ...result });
	},
	/** For whoever asked, after some days. */
	remind: async ({ request, locals }: RequestEvent) => {
		const id = Number(text(await request.formData(), 'id'));
		const user = locals.user!;
		const said = (ok: boolean, message: string) => (ok ? { slug: String(id), ok, message } : fail(400, { slug: String(id), ok, message }));
		const { account } = await askerFor(user);
		if (!account) return said(false, 'Requests aren’t working right now.');
		return inTurn(`remind ${id}`, async () => {
			// It may have been decided a moment ago.
			await refreshAfterChange();
			const r = allRequests().find((x) => x.id === id && x.requestedBy.id === account.id);
			if (!r || !isPending(r)) return said(false, 'This request isn’t waiting anymore.');
			if (!waitsFor(r)?.remind) return said(false, 'You can send a reminder every 3 days.');
			setReminded(r);
			const which = partOf(r);
			const title = await nameFor(r.type, r.media.tmdbId);
			audit(user.name, `Reminded the admins about ${title}`);
			const heard = await anyoneHears('requests', 'requests', user.id);
			void tellThose('requests', { kind: 'requests', title, body: `${nameOf(r)} reminds you: ${which.replace(/^S/, 's') || 'this request'} ${/(seasons|episodes)/i.test(which) ? 'have' : 'has'} been waiting for ${daysWaiting(r)}.`, url: '/requests' }, user.id)
				.catch((e) => console.error('A reminder could not be sent:', e instanceof Error ? e.message : e));
			return said(true, heard ? 'Reminder sent.' : 'The admins have notifications turned off. They’ll see your reminder in their list.');
		});
	},
	/** For whoever decides about requests: ends it for everyone who asked, and can block the title. */
	end: async ({ request, locals }: RequestEvent) => {
		if (!locals.user || !locals.rights.includes('requests')) error(403, 'This is for admins.');
		const data = await request.formData();
		const slug = text(data, 'title');
		const t = readTitle(slug);
		if (!t) return fail(400, { slug, ok: false, message: 'That didn’t work. Reload the page and try again.' });
		const result = await end(t.kind, t.id, locals.user, await askerFor(locals.user), data.has('block'));
		return result.ok ? { slug, ...result } : fail(400, { slug, ...result });
	},
	allow: async ({ request, locals }: RequestEvent) => {
		if (!locals.user || !locals.rights.includes('requests')) error(403, 'This is for admins.');
		const slug = text(await request.formData(), 'title');
		const t = readTitle(slug);
		if (!t) return fail(400, { slug, ok: false, message: 'That didn’t work. Reload the page and try again.' });
		try {
			await allowAgain(t.kind, t.id);
		} catch (e) {
			console.error('A title could not be allowed again:', e instanceof Error ? e.message : e);
			return fail(400, { slug, ok: false, message: TRY_LATER });
		}
		setBlocker(slug, '');
		audit(locals.user.name, `Allowed requests for ${await nameFor(t.kind, t.id)} again`);
		return { slug, ok: true, message: 'It can be requested again.' };
	},
	decide: async ({ request, locals }: RequestEvent) => {
		if (!locals.user || !locals.rights.includes('requests')) error(403, 'This is for admins.');
		const data = await request.formData();
		const id = Number(text(data, 'id'));
		const choice = text(data, 'choice');
		if (!Number.isInteger(id) || (choice !== 'approve' && choice !== 'decline' && choice !== 'retry')) return fail(400, { slug: '', ok: false, message: 'That didn’t work.' });
		const r = allRequests().find((x) => x.id === id);
		const profile = Number(text(data, 'quality') || 0);
		if (!Number.isInteger(profile) || profile < 0) return fail(400, { slug: '', ok: false, message: 'That didn’t work.' });
		const all = once(r?.seasons?.map((s) => s.seasonNumber) ?? []);
		const picked = once(data.getAll('season').map(Number));
		if (picked.length && (choice !== 'approve' || id < 0 || picked.some((n) => !all.includes(n)))) return fail(400, { slug: '', ok: false, message: 'That didn’t work. It may have changed in the meantime.' });
		const some = picked.length < all.length ? picked : [];
		// Nobody has to be told what they just did themselves.
		const [me, mine] = [locals.user.id, { went: false }];
		// Only once it's this one's turn and it still waits. Otherwise it would be taken for somebody else's decision.
		const going = () => {
			mine.went = true;
			decidedBy.set(id, me);
			if (some.length) approvedOnly.set(id, some);
		};
		if (id < 0) going();
		const { cut, ...result }: Outcome & { cut?: boolean } = id < 0 ? await decideEpisodes(id, choice) : await decide(id, choice, { profile, seasons: some, shown: r ? all : undefined, going });
		if (!result.ok && mine.went) {
			decidedBy.delete(id);
			// What is left is still only a part, also when it's approved later.
			if (some.length && !cut) approvedOnly.delete(id);
		}
		if (result.ok && some.length) result.message = `${seasonNames(some)} approved.`;
		if (result.ok) {
			const d = r && (await titleDetails(r.type, r.media.tmdbId).catch(() => null));
			audit(locals.user.name, `${{ approve: 'Approved', decline: 'Declined', retry: 'Retried' }[choice]} ${some.length ? `${seasonNames(some).replace(/^[ST]/, (c) => c.toLowerCase())} of ` : ''}the request for ${d ? (d.title ?? d.name) : `number ${id}`}${r?.requestedBy.displayName ? ` by ${r.requestedBy.displayName}` : ''}`);
		}
		return result.ok ? { slug: String(id), ...result } : fail(400, { slug: String(id), ...result, cut: cut === true });
	}
};

/** A title of which one part is on its way and another still waits for approval. Empty when there is nothing to tell apart. */
export function partsOf(kind: Kind, id: number | null, asker: Asker, date = ''): AskedPart[] {
	const all = id ? requestsFor(kind, id).filter(isActive) : [];
	const [waiting, going] = [all.filter(isPending), all.filter((r) => !isPending(r))];
	if (!waiting.length || !going.length) return [];
	return [going, waiting].map((list) => ({ status: list.map((r) => describe(r, date)).sort(furthest)[0], asked: whoAsked(list, asker, true), started: list === going }));
}
/** The person's own requests for a title that they may still cancel. */
export const cancellable = (kind: Kind, id: number | null, asker: Asker, decides: boolean): Cancel[] => {
	const mine = id && asker.account ? requestsFor(kind, id).filter((r) => r.requestedBy.id === asker.account!.id && canStop(r)) : [];
	return mine.map((r) => ({ id: r.id, part: mine.length > 1 ? partOf(r) : '', started: !isPending(r), waits: !decides && isPending(r) ? waitsFor(r) : null }));
};

const TRY_LATER = 'That didn’t work. Please try again in a few minutes.';
/** Two presses, or two seasons of a show, wait for each other. Otherwise one could bring back what the other stopped. */
function cancel(account: Account, id: number, user: SessionUser): Promise<{ ok: boolean; message: string }> {
	const own = () => allRequests().find((x) => x.id === id && x.requestedBy.id === account.id);
	const shown = own();
	return inTurn(`cancel ${shown ? `${shown.type} ${shown.media.tmdbId}` : id}`, async () => {
		// Where it stands may have changed since the page was made.
		await refreshAfterChange();
		const r = own();
		if (requestsStatus().error) return { ok: false, message: TRY_LATER };
		if (shown && !r) return { ok: true, message: 'Request cancelled.' };
		return r && canStop(r) && (r.episodes || !isPending(r)) ? cancelStarted(r, user) : takeBack(account, id);
	});
}
/** Only after it was stopped is the request taken away. */
async function cancelStarted(r: Request, user: SessionUser): Promise<{ ok: boolean; message: string }> {
	try {
		if (r.episodes) {
			const result = await takeBackEpisodes(r.id);
			if (!result.ok || isPending(r)) return result;
		} else {
			await stop(r);
			await removeRequests([r.id]);
		}
	} catch (e) {
		console.error('A request could not be cancelled:', e instanceof Error ? e.message : e);
		return { ok: false, message: e instanceof ServiceError && /^(This (is|was)|It has|A part)/.test(e.message) ? e.message : TRY_LATER };
	}
	const d = await titleDetails(r.type, r.media.tmdbId).catch(() => null);
	audit(user.name, `Cancelled their request for ${d?.title ?? d?.name ?? 'a title'}`);
	return { ok: true, message: 'Request cancelled.' };
}

const nameFor = (kind: Kind, id: number) => titleDetails(kind, id).then((d) => d.title ?? d.name ?? 'a title', () => 'a title');
/** Allowing a blocked title again makes Seerr forget its old requests, and that would give whoever does both their room back. */
async function keepsRoom(kind: Kind, id: number, asker: Asker): Promise<boolean> {
	const old = own(asker).filter((r) => r.type === kind && r.media.tmdbId === id && !isActive(r) && !isDeclined(r));
	if (!old.length) return false;
	const { limit, days } = (await quotas(asker.account!.id))[kind] ?? {};
	return Boolean(limit) && old.some((r) => !days || Date.parse(r.createdAt) > Date.now() - days * 864e5);
}
/** One after the other, so what is left when one of them can't be stopped is still a request. */
function end(kind: Kind, id: number, user: SessionUser, asker: Asker, blocking: boolean): Promise<{ ok: boolean; message: string }> {
	return inTurn(`cancel ${kind} ${id}`, async () => {
		await refreshAfterChange();
		if (requestsStatus().error) return { ok: false, message: TRY_LATER };
		const title = await nameFor(kind, id);
		const mine = (r: Request) => r.requestedBy.id === asker.account?.id;
		const all = requestsFor(kind, id).filter(isActive);
		const stopped: Request[] = [];
		let ended = false;
		try {
			if (blocking && (await keepsRoom(kind, id, asker))) return { ok: false, message: 'You requested this one yourself, so somebody else has to block it.' };
			for (const r of all.toSorted((a, b) => Number(isPending(a)) - Number(isPending(b)))) {
				if (isPending(r) && !mine(r)) {
					let went = Boolean(r.episodes);
					const going = () => void ((went = true), decidedBy.set(r.id, user.id));
					if (went) going();
					const result = r.episodes ? await decideEpisodes(r.id, 'decline') : await decide(r.id, 'decline', { going });
					if (!result.ok) {
						if (went) decidedBy.delete(r.id);
						return { ok: false, message: result.message };
					}
				} else if (r.episodes) {
					const result = await takeBackEpisodes(r.id);
					if (!result.ok) return result;
				} else {
					if (!isPending(r)) await stop(r, !mine(r));
					await removeRequests([r.id]);
				}
				if (!isPending(r) && !mine(r)) stopped.push(r);
				audit(user.name, `${isPending(r) && !mine(r) ? 'Declined' : 'Cancelled'} the request for ${title} by ${nameOf(r)}`);
			}
			ended = all.length > 0;
			if (blocking) {
				await block(kind, id, title, asker.account?.id ?? 1);
				setBlocker(`${kind}-${id}`, asker.account ? '' : user.name);
				audit(user.name, `Blocked ${title}`);
			}
		} catch (e) {
			console.error('A request could not be ended:', e instanceof Error ? e.message : e);
			if (ended) return { ok: false, message: `${all.length === 1 ? 'The request is' : 'The requests are'} gone, but ${title} isn’t blocked. Please try that again in a few minutes.` };
			return { ok: false, message: e instanceof ServiceError && /^(This (is|was)|It has|A part)/.test(e.message) ? e.message : TRY_LATER };
		} finally {
			if (stopped.length) void tellCancelled(stopped, title, user.id).catch((e) => console.error('Nobody could be told about it:', e instanceof Error ? e.message : e));
		}
		return { ok: true, message: blocking ? `${title} is blocked.` : 'Request cancelled.' };
	});
}
