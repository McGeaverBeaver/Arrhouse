import type { Coming, Day, MonthDay } from '#lib/types.ts';
import { toCard } from '../cards.js';
import { connection } from './connections.js';
import { getJson, join } from './http.js';
import { arrivedAt, findByGuid, movieHere, playUrl, tmdbOfShow, type Item } from './media.js';
import { networksOf } from './running.js';
import { fromTmdb, knowRuns, picture, seerrReady } from './seerr.js';

interface Episode {
	title?: string;
	overview?: string;
	seasonNumber: number;
	episodeNumber: number;
	airDateUtc?: string;
	finaleType?: string;
	hasFile?: boolean;
	/** Older versions of Sonarr leave out the number at TMDB. */
	series?: { title: string; tvdbId?: number; tmdbId?: number; overview?: string; network?: string };
}
interface Movie { title: string; originalTitle?: string; year?: number; tmdbId?: number; imdbId?: string; digitalRelease?: string; physicalRelease?: string; overview?: string; images?: { coverType: string; remoteUrl?: string }[] }

export interface Upcoming extends Omit<Coming, 'href' | 'line' | 'logo' | 'number' | 'play'> {
	at: number;
	guid: string;
	season: number;
	/** 0 for movies. */
	first: number;
	special: string;
	/** The show's number at TMDB, or 0. */
	tmdb: number;
	/** For movies: what else the library may know it by. */
	known?: { imdb: string; titles: string[]; year: number };
	/** Sonarr has no file of it. */
	lacking: boolean;
}

const DAYS = 7;
let cache: { at: number; list: Upcoming[] } = { at: 0, list: [] };
let running: Promise<void> | null = null;
/** The services that didn't answer last time. */
let missing: string[] = [];
let again: ReturnType<typeof setTimeout>;

/** For admins, who can do something about it. */
export const calendarProblem = () => (missing.length ? `${missing.join(' and ')} didn’t answer, so something may be missing here. It is tried again every minute.` : '');

function startOfDay(offset = 0): Date {
	const d = new Date();
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset);
}

const day = (at: number) => new Date(at).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const time = (at: number) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
/** Radarr gives a date as midnight UTC. Read as a moment, it would land on the evening before. */
const dateOnly = (iso: string) => {
	const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
	return +new Date(y, m - 1, d);
};

/** "S2 E4" for the guide and "Season 2, episode 4" for the preview, or "S2 E4–5" for a double. */
function numbers(u: Upcoming, last: number): [string, string] {
	if (u.kind === 'movie') return ['', 'Movie'];
	if (!u.season) return ['Special', 'Special'];
	return last > u.first ? [`S${u.season} E${u.first}–${last}`, `Season ${u.season}, episodes ${u.first} to ${last}`] : [`S${u.season} E${u.first}`, `Season ${u.season}, episode ${u.first}`];
}

async function episodes(start: Date, end: Date): Promise<Upcoming[]> {
	const c = connection('sonarr');
	if (!c) return [];
	const list = await getJson<Episode[]>(
		join(c.url, '/api/v3/calendar', { start: start.toISOString(), end: end.toISOString(), includeSeries: 'true' }),
		{ 'x-api-key': c.key }
	);
	return list.filter((e) => e.series && e.airDateUtc).map((e) => ({
		at: Date.parse(e.airDateUtc!),
		kind: 'show',
		title: e.series!.title,
		time: time(Date.parse(e.airDateUtc!)),
		channel: e.series!.network ?? '',
		season: e.seasonNumber,
		first: e.episodeNumber,
		special: e.finaleType === 'series' ? 'Series finale' : e.finaleType === 'season' ? 'Season finale' : e.episodeNumber === 1 && e.seasonNumber ? 'Season premiere' : '',
		episode: !e.title || e.title === 'TBA' ? '' : e.title,
		text: e.overview || e.series!.overview || '',
		poster: '',
		backdrop: '',
		guid: `tvdb://${e.series!.tvdbId}`,
		tmdb: e.series!.tmdbId || tmdbOfShow(`tvdb://${e.series!.tvdbId}`),
		lacking: e.hasFile === false
	}));
}

async function movies(start: Date, end: Date): Promise<Upcoming[]> {
	const c = connection('radarr');
	if (!c) return [];
	const list = await getJson<Movie[]>(join(c.url, '/api/v3/calendar', { start: new Date(+start - 864e5).toISOString(), end: new Date(+end + 864e5).toISOString() }), { 'x-api-key': c.key });
	return list.flatMap((m) => {
		// Cinema dates are left out: those movies can't be watched here yet.
		const dates = [{ iso: m.digitalRelease, time: 'Streaming release' }, { iso: m.physicalRelease, time: 'Disc release' }].flatMap((d) => (d.iso ? [{ at: dateOnly(d.iso), time: d.time }] : [])).sort((a, b) => a.at - b.at);
		if (!dates.length) return [];
		const { at, time } = dates[0];
		if (!(at >= +start && at < +end)) return [];
		const picture = (type: string) => m.images?.find((i) => i.coverType === type)?.remoteUrl;
		return [{
			at, kind: 'movie' as const, title: m.title, time, channel: '', season: 0, first: 0, special: '', tmdb: 0, lacking: false, episode: '', text: m.overview ?? '',
			poster: fromTmdb('poster', picture('poster')), backdrop: fromTmdb('backdrop', picture('fanart')), guid: `tmdb://${m.tmdbId}`,
			known: { imdb: m.imdbId ?? '', titles: [m.title, m.originalTitle ?? ''].filter(Boolean), year: m.year ?? 0 }
		}];
	});
}

/** "CBC" and "CBC Television (CA)" are one. "Disney+" and "Disney Channel" are not. */
const bare = (name: string) => {
	const all = name.toLowerCase().replace(/\(.*?\)/g, ' ').replaceAll('+', ' plus ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
	return all.replace(/\b(the|tv|television|network)\b/g, ' ').replace(/\s+/g, ' ').trim() || all;
};
/**
 * The logo of the channel Sonarr names, and what it is called. One without a logo keeps its name, and never gets the logo
 * of another. A show that TMDB has on a single network goes by that one, also when Sonarr calls it something else.
 */
function channelOf(u: Upcoming): { channel: string; logo: string } {
	const all = (u.channel && networksOf(u.tmdb)) || [];
	const same = all.filter((n) => bare(n.name) === bare(u.channel));
	const one = same.find((n) => n.name === u.channel) ?? same[0];
	const only = !one && all.length === 1 ? all[0] : undefined;
	const logo = picture('station', (one ?? only)?.logo);
	return { channel: (logo && only?.name) || u.channel, logo };
}

/** If one service is down, the other's titles still show. */
export async function refreshCalendar() {
	running ??= (async () => {
		const [start, end] = [startOfDay(), startOfDay(DAYS)];
		const results = await Promise.allSettled([episodes(start, end), movies(start, end)]);
		const kinds = ['show', 'movie'] as const;
		missing = results.flatMap((r, i) => (r.status === 'rejected' ? [['Sonarr', 'Radarr'][i]] : []));
		clearTimeout(again);
		if (missing.length) again = setTimeout(() => void refreshCalendar(), 60_000).unref();
		const list = results.flatMap((r, i) => {
			if (r.status === 'fulfilled') return r.value;
			console.error('The calendar could not be updated:', r.reason instanceof Error ? r.reason.message : r.reason);
			return cache.list.filter((u) => u.kind === kinds[i]);
		});
		cache = { at: Date.now(), list };
		// For the logos of their channels. Nobody waits for them.
		void knowRuns([...new Set(list.flatMap((u) => u.tmdb || []))], 0, true);
	})().finally(() => (running = null));
	return running;
}

// ---- A whole month.

/** How far somebody can go, in months from now. */
export const FAR = 24;
const KEPT = 10 * 60_000;
/** Nobody waits longer than this for a month. What takes longer comes in when the page looks again. */
const WAIT = 2500;
/** Everybody gets the same answers, so the services are asked once for each month and not for each person. */
const months = new Map<string, { at: number; lists: Record<'show' | 'movie', Upcoming[]>; missing: boolean; busy: Promise<unknown> | null }>();

/** Whole weeks with the month in them, the first one from now being 0. */
export async function month(offset: number, sections: string[], hasMovies: boolean): Promise<{ days: MonthDay[]; missing: boolean; busy: '' | 'new' | 'again' }> {
	const now = new Date();
	const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
	const at = (day: number) => new Date(first.getFullYear(), first.getMonth(), day);
	const before = first.getDay();
	const length = Math.ceil((before + new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()) / 7) * 7;
	const key = [first.getFullYear(), first.getMonth(), connection('sonarr')?.url, connection('radarr')?.url].join(' ');
	const kept = months.get(key) ?? { at: 0, lists: { show: [], movie: [] }, missing: false, busy: null };
	months.delete(key);
	months.set(key, kept);
	for (const old of months.keys()) if (months.size > 30) months.delete(old);
	if (Date.now() - kept.at > (kept.missing ? 60_000 : KEPT)) {
		kept.busy ??= (async () => {
			const [from, to] = [at(1 - before), at(1 - before + length)];
			// Each as soon as it is there, so one that hangs doesn't keep the other back.
			const [shows, films] = await Promise.allSettled([episodes(from, to).then((l) => (kept.lists.show = l)), movies(from, to).then((l) => (kept.lists.movie = l))]);
			Object.assign(kept, { at: Date.now(), missing: shows.status === 'rejected' || films.status === 'rejected' });
			void knowRuns([...new Set(kept.lists.show.flatMap((u) => u.tmdb || []))], 0, true);
		})().finally(() => (kept.busy = null));
		// Older answers show right away.
		if (!kept.at) await Promise.race([kept.busy, new Promise((r) => setTimeout(r, WAIT))]);
	}
	const days = Array.from({ length }, (_, i) => at(1 - before + i));
	return {
		missing: kept.missing, busy: !kept.busy ? '' : kept.at ? 'again' : 'new',
		days: fill([...kept.lists.show, ...kept.lists.movie], days, sections, hasMovies).map((d, i) => ({
			...d, today: days[i].toDateString() === now.toDateString(), past: +days[i] < +startOfDay(), out: days[i].getMonth() !== first.getMonth(),
			long: days[i].toLocaleDateString('en-US', { weekday: 'long' }), date: days[i].toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
		}))
	};
}
/** Whether there is anything that knows what is coming. */
export const calendarReady = () => !!(connection('sonarr') || connection('radarr'));

export function week(sections: string[], hasMovies: boolean): Day[] {
	// All seven, so a phone can show the whole week, or none at all.
	const days = fill(cache.list, Array.from({ length: DAYS }, (_, i) => startOfDay(i)), sections, hasMovies);
	return days.some((d) => d.items.length) ? days : [];
}

/** Shows only appear if the person can already see them; new movies if they have any movie library, and never one from a library that isn't shared with them. */
function fill(list: Upcoming[], dates: Date[], sections: string[], hasMovies: boolean): Day[] {
	const days = dates.map((date, i) => {
		return {
			start: +date,
			end: +new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1),
			name: i === 0 ? 'Today' : date.toLocaleDateString('en-CA', { weekday: 'long' }),
			short: i === 0 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short' }),
			number: date.getDate(),
			date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
			found: [] as { u: Upcoming; last: number; lacking: boolean; item: Item | undefined }[]
		};
	});
	for (const u of [...list].sort((a, b) => a.at - b.at)) {
		const day = days.find((d) => u.at >= d.start && u.at < d.end);
		if (!day) continue;
		const here = u.known ? movieHere([u.guid, ...(u.known.imdb ? [`imdb://${u.known.imdb}`] : [])], u.known.titles, u.known.year, sections) : findByGuid(u.kind, u.guid, sections);
		if (here === 'hidden' || (!here && (u.kind === 'show' || !hasMovies))) continue;
		const item = here;
		// A daily show or a double episode is one line, not several.
		const same = day.found.find((f) => f.u.kind === u.kind && f.u.guid === u.guid);
		if (same) {
			if (same.u.season === u.season) { same.last = Math.max(same.last, u.first); same.lacking ||= u.lacking; }
			continue;
		}
		day.found.push({ u, last: u.first, lacking: u.lacking, item });
	}
	const entry = ({ u, last, lacking, item: known }: (typeof days)[number]['found'][number]): Coming => {
		// Plex can number episodes differently than Sonarr. Before one is on, Sonarr must have it too.
		const early = lacking && u.at > Date.now();
		const there = u.kind === 'show' ? !early && arrivedAt(u.guid, u.season, u.first, last, sections) : known && { item: known, key: known.key };
		const item = (there || undefined)?.item ?? known;
		const card = item && toCard(item);
		const outside = u.kind === 'movie' && seerrReady() ? `/title/movie-${u.guid.slice('tmdb://'.length)}` : '';
		const [number, full] = numbers(u, last);
		const double = last > u.first;
		const { channel, logo } = channelOf(u);
		return {
			kind: u.kind, title: u.title, time: u.time, channel, logo, number, episode: double ? '' : u.episode, text: u.text,
			line: [full, u.special, u.kind === 'movie' ? `${u.time} ${day(u.at)}` : `${day(u.at)} at ${u.time}`, channel].filter(Boolean).join(' · '),
			poster: card?.poster || u.poster, backdrop: card?.backdrop || u.backdrop, href: card ? `/title/${card.key}` : outside,
			play: there ? playUrl(there.key) : ''
		};
	};
	return days.map(({ name, short, number, date, found }) => ({ name, short, number, date, items: found.map(entry) }));
}
