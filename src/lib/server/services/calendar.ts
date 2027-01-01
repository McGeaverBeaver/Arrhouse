import type { Coming, Day } from '#lib/types.ts';
import { toCard } from '../cards.js';
import { connection } from './connections.js';
import { getJson, join } from './http.js';
import { arrivedAt, findByGuid, playUrl, tmdbOfShow } from './media.js';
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
interface Movie { title: string; tmdbId?: number; digitalRelease?: string; physicalRelease?: string; overview?: string; images?: { coverType: string; remoteUrl?: string }[] }

export interface Upcoming extends Omit<Coming, 'href' | 'line' | 'logo' | 'number' | 'play'> {
	at: number;
	guid: string;
	season: number;
	/** 0 for movies. */
	first: number;
	special: string;
	/** The show's number at TMDB, or 0. */
	tmdb: number;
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
			poster: fromTmdb('poster', picture('poster')), backdrop: fromTmdb('backdrop', picture('fanart')), guid: `tmdb://${m.tmdbId}`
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
	const logo = picture('channel', (one ?? only)?.logo);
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
			console.error('Coming this week could not be updated:', r.reason instanceof Error ? r.reason.message : r.reason);
			return cache.list.filter((u) => u.kind === kinds[i]);
		});
		cache = { at: Date.now(), list };
		// For the logos of their channels. Nobody waits for them.
		void knowRuns([...new Set(list.flatMap((u) => u.tmdb || []))], 0, true);
	})().finally(() => (running = null));
	return running;
}

/** Shows only appear if the person can already see them; new movies if they have any movie library. */
export function week(sections: string[], hasMovies: boolean): Day[] {
	const days = Array.from({ length: DAYS }, (_, i) => {
		const date = startOfDay(i);
		return {
			start: +date,
			end: +startOfDay(i + 1),
			name: i === 0 ? 'Today' : date.toLocaleDateString('en-CA', { weekday: 'long' }),
			short: i === 0 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short' }),
			number: date.getDate(),
			date: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
			found: [] as { u: Upcoming; last: number; lacking: boolean; item: ReturnType<typeof findByGuid> }[]
		};
	});
	for (const u of [...cache.list].sort((a, b) => a.at - b.at)) {
		const day = days.find((d) => u.at >= d.start && u.at < d.end);
		if (!day) continue;
		const item = findByGuid(u.kind, u.guid, sections);
		if (u.kind === 'show' ? !item : !hasMovies) continue;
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
	// All seven, so a phone can show the whole week, or none at all.
	return days.some((d) => d.found.length) ? days.map(({ name, short, number, date, found }) => ({ name, short, number, date, items: found.map(entry) })) : [];
}
