import type { Place, SessionUser, Status } from '#lib/types.ts';
import { db } from '../db.js';
import { isServerOnly } from '../roles.js';
import { connection, mediaServer, serverName } from './connections.js';
import { linkedTo } from './linked.js';
import { join, request, ServiceError } from './http.js';
import type { Rating, Rules } from '#lib/types.ts';
import { followed, givenBack, isAboveRules, permissionsFor } from './permissions.js';
import { findByGuid, onServer, accountNames, accountNumber, whereabouts } from './media.js';
import { normalise } from '../text.js';
import { inTurn } from '../turns.js';
import type { Outside } from '../images.js';
import { nearest } from '../typos.js';
import { aimOf } from './aims.js';
import { waits } from './arr.js';
import { onlyInCinemas } from './cinemas.js';
import { isStale, learnShow, networksOf, runOf } from './running.js';

/*
 * Left out on purpose: requesting from someone's Plex Watchlist. Seerr can do that by itself, but its sync asks for
 * every season of a show (`seasons: 'all'` in its server/lib/watchlistsync.ts, December 2026), and that can fill a server.
 */

export type Kind = 'movie' | 'tv';

// What Seerr sends, as far as it is used here. The numbers are its own status codes.
export const REQUEST = { pending: 1, approved: 2, declined: 3, failed: 4, completed: 5 } as const;
const MEDIA = { unknown: 1, pending: 2, processing: 3, partial: 4, available: 5, blocked: 6, deleted: 7 } as const;

interface Download { size: number; sizeLeft: number; status?: string; estimatedCompletionTime?: string }
interface Media {
	id?: number;
	tmdbId: number;
	tvdbId?: number | null;
	status: number;
	/** For a second copy in 4K, which this site leaves alone. */
	status4k?: number;
	/** Which Radarr or Sonarr it was sent to, and its number there. */
	serviceId?: number | null;
	externalServiceId?: number | null;
	/** Only with the details of a title. */
	requests?: Pick<Request, 'id' | 'status' | 'is4k' | 'seasons'>[];
	seasons?: { seasonNumber: number; status: number }[];
	downloadStatus?: Download[];
}
export interface Request {
	id: number;
	status: number;
	type: Kind;
	createdAt: string;
	updatedAt: string;
	is4k?: boolean;
	media: Media;
	seasons?: { seasonNumber: number; status: number }[];
	/** Only for single episodes, which are asked for here and not in Seerr. Those requests have a number below zero. */
	episodes?: number[];
	/** With `episodes`: everything that was out of the season. */
	whole?: boolean;
	requestedBy: { id: number; displayName?: string };
	/** Only filled in when someone chose something other than usual. */
	serverId?: number | null;
	profileId?: number | null;
	rootFolder?: string | null;
	languageProfileId?: number | null;
	tags?: number[] | null;
}
export interface Account { id: number; email: string; plexId?: number | null; plexUsername?: string | null; jellyfinUserId?: string | null; jellyfinUsername?: string | null; username?: string | null; displayName?: string; createdAt?: string; permissions: number }
interface Result {
	id: number;
	popularity?: number;
	mediaType: string;
	/** Two letters, for the language it was made in. */
	originalLanguage?: string;
	title?: string;
	name?: string;
	overview?: string;
	releaseDate?: string;
	firstAirDate?: string;
	posterPath?: string | null;
	backdropPath?: string | null;
	adult?: boolean;
	voteAverage?: number;
	voteCount?: number;
	genreIds?: number[];
	mediaInfo?: Media;
}
export interface Company { id: number; name: string; logoPath?: string | null; headquarters?: string }
export interface Details extends Result {
	runtime?: number;
	/** Of a show, such as "Returning Series" or "Ended". */
	status?: string;
	numberOfSeasons?: number;
	genres?: { id?: number; name: string }[];
	seasons?: { seasonNumber: number; name: string; episodeCount: number; airDate?: string | null }[];
	credits?: { cast?: { id?: number; name: string; character?: string; profilePath?: string | null }[]; crew?: { id?: number; name: string; job?: string; profilePath?: string | null }[] };
	/** Of a show. Seerr passes this on as TMDB wrote it. */
	createdBy?: { id?: number; name: string; profile_path?: string | null }[];
	networks?: Company[];
	productionCompanies?: Company[];
	imdbId?: string | null;
	externalIds?: { imdbId?: string | null; tvdbId?: number | null };
	keywords?: { id: number }[];
	/** The series that a movie is a part of. */
	collection?: { id: number; name: string } | null;
	/** Where it can be watched in each country, by JustWatch. */
	watchProviders?: { iso_3166_1: string; flatrate?: { id: number; name: string; logoPath?: string | null; displayPriority?: number }[] }[];
	relatedVideos?: { site?: string; type?: string; key?: string; name?: string }[];
}
export interface Title {
	kind: Kind;
	id: number;
	title: string;
	year: string;
	date: string;
	summary: string;
	poster: string;
	backdrop: string;
	media?: Media;
	/** What people at TMDB think, out of ten, and how many of them. */
	rating: number;
	votes: number;
	/** As TMDB counts it, the same way for movies and shows. */
	popularity: number;
	/** The language it was made in, as two letters. Empty when that isn't known. */
	language: string;
	/** TMDB's numbers for them. Only what comes from a list has these. */
	genres: number[];
}

/** When Seerr last didn't answer at all. For a while after that nobody waits long for it. */
let silent = -Infinity;

/**
 * Seerr treats a call without a person as its owner, who may do anything. So everything a visitor
 * asks for goes through `as`, and this key-only form is for reading and for admins.
 */
async function call<T>(path: string, query: Record<string, string> = {}, options: { method?: string; body?: unknown; as?: number; timeout?: number } = {}): Promise<T> {
	const c = connection('seerr');
	if (!c) throw new ServiceError('Seerr is not connected.');
	const url = join(c.url, `/api/v1${path}`);
	// Seerr refuses a space written as +, and some punctuation that browsers leave alone.
	url.search = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/[!'()*]/g, (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase())}`).join('&');
	const reading = !options.method;
	const usual = options.timeout ?? (reading && Date.now() - silent < 20_000 ? 2000 : 10_000);
	const response = await request(
		url,
		{
			accept: 'application/json',
			'x-api-key': c.key,
			...(options.as === undefined ? {} : { 'x-api-user': String(options.as) }),
			...(options.body === undefined ? {} : { 'content-type': 'application/json' })
		},
		usual,
		{ method: options.method ?? 'GET', body: options.body === undefined ? undefined : JSON.stringify(options.body) }
	).catch((error) => {
		if (error instanceof ServiceError && !error.status) silent = Date.now();
		throw error;
	});
	silent = -Infinity;
	const text = await response.text();
	return (text ? JSON.parse(text) : undefined) as T;
}

/** Remembers answers for a while and lets simultaneous askers share one call. A failure is asked again right away, or after `pause` minutes. */
function remembered<T>(minutes: number, limit = 500, pause = 0) {
	const kept = new Map<string, { at: number; value: Promise<T> }>();
	return {
		get(key: string, load: () => Promise<T>): Promise<T> {
			const old = kept.get(key);
			if (old && Date.now() - old.at < minutes * 60_000) return old.value;
			const value = load();
			kept.delete(key);
			kept.set(key, { at: Date.now(), value });
			value.catch(() => {
				if (kept.get(key)?.value !== value) return;
				if (pause) kept.set(key, { at: Date.now() - (minutes - pause) * 60_000, value });
				else kept.delete(key);
			});
			if (kept.size > limit) kept.delete(kept.keys().next().value!);
			return value;
		},
		drop: (key: string) => void kept.delete(key),
		clear: () => kept.clear()
	};
}

const accountsKept = remembered<Account[]>(5);
const detailsKept = remembered<Details>(10);
const seriesKept = remembered<Series>(10, 200);
const quotaKept = remembered<{ movie?: Quota; tv?: Quota }>(1);
const searchesKept = remembered<{ titles: Title[]; people: Hit[]; more: boolean }>(5);
const companiesKept = remembered<Hit[]>(60);
/** Every page of a show asks for it, so after an error it waits a minute. */
const blockedKept = remembered<Blocked[]>(5, 1, 1);
const qualitiesKept = remembered<Qualities>(5);
const episodesKept = remembered<{ number: number; title: string; date: string }[]>(10);
/** Home asks for these on every look, so while TMDB or Seerr is down they wait. */
const PAUSE = 5;
const soonKept = remembered<Title[]>(60, 40, PAUSE);
const trendingKept = remembered<Title[]>(60, 1, PAUSE);
const popularKept = remembered<Title[]>(6 * 60, 40, PAUSE);
const knownKept = remembered<Title[]>(24 * 60);
const alikeKept = remembered<Title[]>(24 * 60, 2000, PAUSE);
const rottenKept = remembered<Rating[]>(24 * 60, 2000);
const peopleKept = remembered<Person>(60);
const namesKept = remembered<string[]>(60);
const studiosKept = remembered<Studio>(60);
/** What of a list isn't in the library, for the rows on Home. */
export const newKept = remembered<{ titles: Title[]; failed: boolean }>(60, 400);
const foundKept = remembered<{ titles: Title[]; total: number }>(60, 600);
/** Lists that hardly ever change. */
const genresKept = remembered<Genre[]>(24 * 60, 2, PAUSE);
const sliderKept = remembered<{ id: number; name: string; picture: string }[]>(24 * 60, 2, PAUSE);
const servicesKept = remembered<Service[]>(24 * 60, 100);
const placesKept = remembered<{ code: string; name: string }[]>(24 * 60, 2);
const countryKept = remembered<string>(60, 1, PAUSE);
const wordsKept = remembered<{ id: number; name: string }[]>(60, 200);

export const seerrReady = () => connection('seerr') !== null;

export function forgetSeerr() {
	for (const kept of [accountsKept, blockedKept, detailsKept, seriesKept, quotaKept, episodesKept, searchesKept, trendingKept, popularKept, soonKept, knownKept, alikeKept, rottenKept, companiesKept, qualitiesKept, peopleKept, namesKept, studiosKept, foundKept, newKept, genresKept, sliderKept, servicesKept, placesKept, countryKept, wordsKept]) kept.clear();
	snapshot = { at: 0, from: '', list: [], error: '' };
	latest = { at: -Infinity, open: '', list: [] };
	lastAccounts = null;
	slow.at = silent = -Infinity;
	rests.clear();
	noAnswer.clear();
	noRun.clear();
}

// ---- When TMDB or Seerr is down.

/** After a few failures in a row nothing of that sort is asked for a while, for anyone, and longer each time. */
type Sort = 'languages' | 'lists' | 'alike' | 'runs' | 'favorites' | 'covers';
const rests = new Map<Sort, { until: number; minutes: number; failures: number }>();
export const FAILURES = 3;
export const resting = (sort: Sort) => (rests.get(sort)?.until ?? 0) > Date.now();

/** For what nobody is waiting for. A page that somebody opened asks without this. */
export async function gently<T>(sort: Sort, ask: () => Promise<T>): Promise<T> {
	if (resting(sort)) throw new Error('Waiting before asking for suggestions again.');
	try {
		const answer = await ask();
		rests.delete(sort);
		return answer;
	} catch (error) {
		// The ones that were on their way when the others failed don't make it longer.
		if (!resting(sort)) {
			const { minutes, failures } = rests.get(sort) ?? { minutes: 0, failures: 0 };
			const next = Math.min(60, minutes * 2 || PAUSE);
			rests.set(sort, failures + 1 < FAILURES ? { until: 0, minutes, failures: failures + 1 } : { until: Date.now() + next * 60_000, minutes: next, failures });
		}
		throw error;
	}
}

// ---- Who is who.

let lastAccounts: Account[] | null = null;
let slow: { at: number; error: unknown } = { at: -Infinity, error: null };
/** Every page asks for these. While Seerr doesn't answer, the last list goes on, and only one page in a while waits for it. */
export const accounts = async (): Promise<Account[]> => {
	const begun = Date.now();
	try {
		if (begun - slow.at < 30_000) throw slow.error;
		return (lastAccounts = await accountsKept.get('all', async () => (await call<{ results: Account[] }>('/user', { take: '1000', sort: 'displayname' })).results));
	} catch (error) {
		if (Date.now() - begun > 1000) slow = { at: Date.now(), error };
		if (lastAccounts) return lastAccounts;
		throw error;
	}
};

export const forgetAccounts = () => {
	accountsKept.clear();
	slow.at = -Infinity;
};
/** Accounts are numbered by Plex, or named by Jellyfin. */
const numberOf = (a: Account) => (mediaServer() === 'jellyfin' ? (a.jellyfinUserId ?? '').replaceAll('-', '').toLowerCase() : String(a.plexId ?? ''));
export const accountHas = async (number: string) => (await accounts()).some((a) => numberOf(a) === number);
/** Has Seerr make an account for one person on the media server. Its number, or `null` when Seerr doesn't know them there. */
export async function importAccount(server: 'plex' | 'jellyfin', number: string): Promise<number | null> {
	const options = { method: 'POST', timeout: 20_000 };
	if (server === 'jellyfin') {
		// It would make a nameless one for somebody it can't find.
		const there = await call<{ id: string }[]>('/settings/jellyfin/users', {}, { timeout: 15_000 });
		if (!there.some((u) => u.id.replaceAll('-', '').toLowerCase() === number)) return null;
	}
	const made = server === 'jellyfin'
		? await call<Account[]>('/user/import-from-jellyfin', {}, { ...options, body: { jellyfinUserIds: [number] } })
		: (await call<{ createdUsers?: Account[] } | Account[]>('/user/import-from-plex', {}, { ...options, body: { plexIds: [number] } }));
	forgetAccounts();
	const list = Array.isArray(made) ? made : (made.createdUsers ?? []);
	return list[0]?.id ?? null;
}
export const accountName = (a: Account) => a.displayName || a.username || a.plexUsername || a.jellyfinUsername || a.email;

/** The Seerr account this person's requests go under. Never guesses: without a match there is no account. */
export async function accountFor(user: Pick<SessionUser, 'id' | 'email'>): Promise<Account | null> {
	if (!seerrReady()) return null;
	const list = await accounts();
	const chosen = (db.prepare('SELECT seerr_user FROM users WHERE id = ?').get(user.id) as { seerr_user: number } | undefined)?.seerr_user;
	if (chosen) return list.find((a) => a.id === chosen) ?? null;
	const is = (name: string) => (a: Account) => name !== '' && a.email?.toLowerCase() === name;
	const { own: id, picked } = linkedTo(user.id);
	const jellyfin = mediaServer() === 'jellyfin';
	// On Jellyfin an admin picks the account itself. On Plex they pick a name, which is looked at below.
	const account = (jellyfin && picked) || id;
	const own = (account && list.find((a) => numberOf(a) === account)) || (!isServerOnly(user.id) && list.find(is(user.email.toLowerCase())));
	if (own) return own;
	const names = await accountNames(user);
	const known = list.find((a) => names.some((n) => is(n)(a) || a.plexUsername?.toLowerCase() === n));
	if (known || !names.length) return known ?? null;
	// Another name there, and the same account on Plex.
	const theirs = await accountNumber(user);
	return (theirs && list.find((a) => numberOf(a) === theirs)) || null;
}

const MAY = { admin: 2, manage: 16, any: 32, movie: 262_144, tv: 524_288 };
export const mayRequest = (a: Account | null, kind: Kind) => a !== null && (a.permissions & (MAY.admin | MAY.any | MAY[kind])) !== 0;

// ---- Requests. One copy for everyone, refreshed every minute.

let snapshot: { at: number; /** The Seerr it came from. */ from: string; list: Request[]; error: string } = { at: 0, from: '', list: [], error: '' };
const address = () => connection('seerr')?.url ?? '';
let running: Promise<void> | null = null;

export const requestsStatus = () => ({ at: snapshot.at, error: snapshot.error, current: snapshot.from === address() });

/** The latest hundred, with the finished ones. They only change when one of the open ones does, so mostly they needn't be asked for. */
let latest: { at: number; open: string; list: Request[] } = { at: -Infinity, open: '', list: [] };
const LATEST_FOR = 15 * 60_000;

/** The ones that are kept here instead of in Seerr. */
let others: { load: () => Promise<Request[]>; list: Request[] } = { load: async () => [], list: [] };
export const withRequests = (load: () => Promise<Request[]>) => void (others.load = load);
async function loadOthers() {
	others.list = await others.load().catch((error) => {
		console.error('Requests for episodes could not be read:', error instanceof Error ? error.message : error);
		return others.list;
	});
}
/** After a change to one of those. Seerr has nothing new to say then. */
export async function reread() {
	await loadOthers();
	if (!asking) heard();
}

/** What happens after each reading, for the notifications. */
let heard = () => {};
export const afterReading = (work: () => void) => void (heard = work);
/** How many requests are being made right now. One that is approved by itself waits for a moment first, and nobody has to hear of that. */
let asking = 0;

/** Seerr asks Sonarr and Radarr something for each list of requests, so every question here counts three times. */
export function refreshRequests(): Promise<void> {
	running ??= load().finally(() => (running = null));
	return running;
}

/** Every request that isn't finished, however many there are. */
async function unfinished(): Promise<Request[]> {
	const all: Request[] = [];
	for (let page = 0; page < 10; page++) {
		const { results } = await call<{ results: Request[] }>('/request', { take: '200', skip: String(page * 200), filter: 'unavailable' }, { timeout: 20_000 });
		all.push(...results);
		if (results.length < 200) break;
	}
	return all;
}

async function load(): Promise<void> {
	if (!seerrReady()) return;
	const from = address();
	if (snapshot.from !== from) latest.at = -Infinity;
	try {
		const open = await unfinished();
		const now = JSON.stringify(open.map((r) => [r.id, r.status, r.media?.status]).sort());
		if (now !== latest.open || Date.now() - latest.at > LATEST_FOR)
			latest = { at: Date.now(), open: now, list: (await call<{ results: Request[] }>('/request', { take: '100', filter: 'all', sort: 'modified' }, { timeout: 20_000 })).results };
		// Half of it could be from another Seerr, when the address was changed in the meantime.
		if (address() !== from) return load();
		// What is open was read last, so that counts.
		const list = [...new Map([...latest.list, ...open].map((r) => [r.id, r])).values()].filter((r) => r.media && !r.is4k);
		snapshot = { at: Date.now(), from, list: list.sort((a, b) => b.id - a.id), error: '' };
		await loadOthers();
		if (!asking) heard();
	} catch (error) {
		if (address() !== from) return load();
		snapshot = { ...snapshot, error: error instanceof ServiceError ? error.message : 'Seerr answered in a way we did not expect.' };
		console.error('Requests could not be updated:', error instanceof Error ? error.message : error);
	}
}

/** After a change, a reading that began before it would be out of date, so wait for a new one. */
export async function refreshAfterChange() {
	if (running) await running;
	latest.at = -Infinity;
	await refreshRequests();
}

export const allRequests = () => (others.list.length ? [...snapshot.list, ...others.list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)) : snapshot.list);
export const requestsFor = (kind: Kind, id: number) => allRequests().filter((r) => r.type === kind && r.media.tmdbId === id);

export const isOpen = (r: Request) => r.status === REQUEST.pending || r.status === REQUEST.approved || r.status === REQUEST.failed;

function seasonsReady(r: Request): boolean {
	if (r.type === 'movie' || !r.seasons?.length) return false;
	return r.seasons.every((s) => r.media.seasons?.find((m) => m.seasonNumber === s.seasonNumber)?.status === MEDIA.available);
}
export const isReady = (r: Request) => r.status === REQUEST.completed || (r.status === REQUEST.approved && (r.media.status === MEDIA.available || seasonsReady(r)));
/** It was here once, and has been deleted since. */
export const isGone = (r: Request) => {
	const was = (status?: number) => status === MEDIA.deleted || status === MEDIA.unknown;
	return r.status === REQUEST.completed && (was(r.media.status) || (r.type === 'tv' && Boolean(r.seasons?.length) && r.seasons!.every((s) => was(r.media.seasons?.find((m) => m.seasonNumber === s.seasonNumber)?.status))));
};
export const isPending = (r: Request) => r.status === REQUEST.pending;
export const isDeclined = (r: Request) => r.status === REQUEST.declined;

function left(minutes: number): string {
	if (!Number.isFinite(minutes) || minutes <= 0) return '';
	if (minutes < 60) return `, about ${Math.max(1, Math.round(minutes))} ${Math.round(minutes) <= 1 ? 'minute' : 'minutes'} left`;
	const hours = Math.round(minutes / 60);
	return hours < 48 ? `, about ${hours} ${hours === 1 ? 'hour' : 'hours'} left` : '';
}

export function longDate(date: string): string {
	const d = new Date(`${date.slice(0, 10)}T12:00:00`);
	const sameYear = d.getFullYear() === new Date().getFullYear();
	return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}
/** By the date here. In the evening it is already tomorrow in UTC. */
export const notOutYet = (date: string) => date !== '' && date.slice(0, 10) > new Date().toLocaleDateString('en-CA');

/** How the download of something goes, when there is one. */
function download(d: Download[] = []): Status | null {
	const size = d.reduce((n, i) => n + i.size, 0);
	if (!size) return null;
	const percent = Math.min(99, Math.max(0, Math.round((1 - d.reduce((n, i) => n + i.sizeLeft, 0) / size) * 100)));
	if (d.some((i) => /warning|failed|error/i.test(i.status ?? ''))) return { state: 'stuck', step: 3, text: 'The download has a problem, and it needs a hand', percent };
	if (d.every((i) => i.sizeLeft === 0)) return { state: 'downloading', step: 3, text: 'Downloaded. Almost ready', percent: 99 };
	if (d.every((i) => i.sizeLeft === 0 || waits(i.status))) return { state: 'approved', step: 2, text: 'Approved. Waiting to download', percent: null };
	const end = Math.max(...d.map((i) => Date.parse(i.estimatedCompletionTime ?? '')).filter(Number.isFinite));
	return { state: 'downloading', step: 3, text: `Downloading${left((end - Date.now()) / 60_000)}`, percent };
}

/** Nothing is downloaded yet. The reason, as far as that is certain. It's the same whether somebody asked for it here or added it in Radarr or Sonarr. */
function coming(kind: Kind, id: number, date: string, what = kind === 'tv' ? 'episodes' : 'a copy'): Status {
	const base = { state: 'approved' as const, step: 2, percent: null };
	if (notOutYet(date)) return { ...base, text: `Approved. It comes out ${longDate(date)}` };
	return { ...base, text: kind === 'movie' && onlyInCinemas(id) ? 'Approved. It’s only in cinemas so far' : `Approved. Looking for ${what}` };
}

/** Something that was approved this long ago has reached Radarr or Sonarr, and their lists here. */
const SETTLED = 15 * 60_000;
/** What Radarr or Sonarr isn't looking for, although it was approved. `season` is for one of them alone. */
function idle(r: Request, season?: number): Status | null {
	const aim = r.episodes || Date.now() - Date.parse(r.updatedAt) < SETTLED ? null : aimOf(r.type, r.media);
	if (!aim || (r.type === 'movie' && (aim.looking || aim.have))) return null;
	const base = { state: 'approved' as const, step: 2, percent: null };
	const numbers = season === undefined ? (r.seasons ?? []).map((s) => s.seasonNumber) : [season];
	const stands = numbers.map((n) => aim.season(n));
	if (stands.includes('looking') || stands.includes('here')) return null;
	const next = numbers[stands.indexOf('coming')];
	if (next !== undefined) return { ...base, text: comesOut(aim.dateOf(next)) };
	return { ...base, text: 'Approved, but nothing is looking for it now' };
}
const comesOut = (date: string) => `Approved. ${date ? `It comes out ${longDate(date)}` : 'It isn’t out yet'}`;

/** Where one request stands, in words anyone can follow. */
export function describe(r: Request, date = '', season?: number): Status {
	if (isGone(r)) return { state: 'none', step: 0, text: 'Not in the library anymore', percent: null };
	if (isReady(r)) return { state: 'ready', step: 4, text: 'Ready to watch', percent: null };
	if (r.status === REQUEST.pending) return { state: 'waiting', step: 1, text: 'Waiting for approval', percent: null };
	if (r.status === REQUEST.declined) return { state: 'declined', step: 0, text: 'This request was declined', percent: null };
	if (r.status === REQUEST.failed) return { state: 'stuck', step: 2, text: 'Something went wrong after approval, and it needs a hand', percent: null };
	return download(r.media.downloadStatus) ?? idle(r, season) ?? coming(r.type, r.media.tmdbId, date, r.episodes?.length === 1 ? 'the episode' : undefined);
}

const ORDER = ['stuck', 'downloading', 'approved', 'waiting'];
export const furthest = (a: Status, b: Status) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state);

/** The file is there, and Plex or Jellyfin hasn't added it yet. */
export const notInYet = (): Status => ({ state: 'approved', step: 3, text: `Downloaded, but not in ${serverName()} yet`, percent: null });
/** Seerr says that there is a copy, and this person can't watch it. */
export function away(t: Pick<Title, 'kind' | 'id' | 'title' | 'year'>, sections: string[]): Status {
	const at = whereabouts(t.kind === 'movie' ? 'movie' : 'show', t.id, t.title, Number(t.year), sections);
	if (at === 'absent') return notInYet();
	return { state: 'elsewhere', step: 0, text: at === 'hidden' ? 'Not shared with you' : 'In the library', percent: null };
}

/** One status for a title this person can't play yet. */
export function titleStatus(t: Title, sections: string[]): Status {
	const open = requestsFor(t.kind, t.id).filter((r) => isOpen(r) && !isReady(r)).map((r) => describe(r, t.date));
	const best = open.sort(furthest)[0];
	if (best) return best;
	const s = t.media?.status;
	if (s === MEDIA.available || s === MEDIA.partial) return away(t, sections);
	if (s === MEDIA.blocked) return { state: 'blocked', step: 0, text: 'Can’t be requested', percent: null };
	if (s === MEDIA.processing) {
		const busy = download(t.media?.downloadStatus);
		const aim = busy ? null : aimOf(t.kind, t.media);
		if (busy || !aim || aim.looking) return busy ?? coming(t.kind, t.id, t.date);
		if (aim.next) return aim.older
			? { state: 'none', step: 0, text: `Season ${aim.next.n} ${aim.next.date ? `comes out ${longDate(aim.next.date)}` : 'isn’t out yet'}`, percent: null, soon: true }
			: { state: 'approved', step: 2, text: comesOut(aim.next.date), percent: null };
		if (aim.have) return away(t, sections);
	}
	if (notOutYet(t.date)) return { state: 'none', step: 0, text: `Comes out ${longDate(t.date)}`, percent: null, soon: true };
	return { state: 'none', step: 0, text: 'Not in the library', percent: null };
}

/** Season numbers that are already on their way, from any person's request. */
export function seasonsRequested(id: number): Map<number, Status> {
	const map = new Map<number, Status>();
	for (const r of requestsFor('tv', id).filter((r) => isOpen(r) && !isReady(r) && (!r.episodes || r.whole))) for (const s of r.seasons ?? []) map.set(s.seasonNumber, describe(r, '', s.seasonNumber));
	return map;
}

// ---- Finding titles.

export const picture = (kind: Outside, path?: string | null) => (path && /^\/[\w-]+\.(jpg|png)$/.test(path) ? `/img/new/${kind}${path}` : '');
/** The same picture through this server, from its address at TMDB. */
export const fromTmdb = (kind: 'poster' | 'backdrop', url = '') => (/^https:\/\/image\.tmdb\.org\//.test(url) ? picture(kind, url.slice(url.lastIndexOf('/'))) : '');

/** TMDB keeps Cantonese apart from Chinese, under a code of its own. */
export const languageOf = (r: Pick<Result, 'originalLanguage'>) => (r.originalLanguage === 'cn' ? 'zh' : (r.originalLanguage ?? ''));

export function toTitle(r: Result, kind: Kind): Title {
	const date = (kind === 'movie' ? r.releaseDate : r.firstAirDate) ?? '';
	return {
		kind, id: r.id, date, year: date.slice(0, 4),
		title: r.title || r.name || 'Untitled',
		summary: r.overview ?? '',
		// TheTVDB may have one for a show, and Sonarr knows where.
		poster: picture('poster', r.posterPath) || (kind === 'tv' && connection('sonarr') ? `/img/cover/${r.id}` : ''),
		backdrop: picture('backdrop', r.backdropPath),
		media: r.mediaInfo,
		rating: r.voteAverage ?? 0,
		votes: r.voteCount ?? 0,
		popularity: r.popularity ?? 0,
		language: languageOf(r),
		genres: r.genreIds ?? []
	};
}
const toTitles = (list: Result[]) => list.filter((r) => (r.mediaType === 'movie' || r.mediaType === 'tv') && !r.adult).map((r) => toTitle(r, r.mediaType as Kind));

/** Someone or a studio that a search found. */
export interface Hit { id: number; name: string; photo: string; /** As TMDB counts it, like a title's. */ popularity?: number; /** Titles somebody is known for. */ known: string[] }
/** Every word that was typed begins a word of the name. */
function isCalled(name: string, q: string): boolean {
	const words = normalise(name).split(' ');
	return normalise(q).split(' ').every((w) => w !== '' && words.some((n) => n.startsWith(w)));
}
/** TMDB keeps some people under their name in other letters, and lists the one that most people know among their other names. */
const inLatin = (name: string) => /\p{Script=Latin}/u.test(name);
interface Called { name: string; alsoKnownAs?: string[] | null; biography?: string | null }
/** The name to show first, then the others in Latin letters. What a biography begins with is the name that people know. */
function namesOf(p: Called): string[] {
	if (inLatin(p.name)) return [p.name];
	const at = (n: string) => ((i) => (i < 0 ? Infinity : i))((p.biography ?? '').indexOf(n));
	return [...(p.alsoKnownAs ?? []).filter(inLatin).sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b))), p.name];
}
/** So many of them are looked up for one page of a search. */
const LOOKED_UP = 3;
async function alsoCalled(id: number, q: string): Promise<string | undefined> {
	const names = await namesKept.get(String(id), async () => namesOf(await call<Called>(`/person/${id}`))).catch(() => []);
	return names.find((n) => isCalled(n, q));
}
/** Titles, and people by name, best first. Of the people only those that somebody may know. */
export const searchAll = (q: string, page = 1) => searchesKept.get(`${page} ${q.toLowerCase()}`, async () => {
	const { results } = await call<{ results: (Result & { profilePath?: string | null; knownFor?: Result[] })[] }>('/search', { query: q, page: String(page) });
	let left = inLatin(q) ? LOOKED_UP : 0;
	const people = await Promise.all(results.filter((r) => r.mediaType === 'person' && !r.adult && r.name && r.profilePath).map(async (r) => {
		const known = toTitles(r.knownFor ?? []).map((t) => t.title);
		const name = !known.length ? undefined : isCalled(r.name!, q) ? r.name! : !inLatin(r.name!) && left-- > 0 ? await alsoCalled(r.id, q) : undefined;
		return name ? [{ id: r.id, name, photo: picture('face', r.profilePath), known, popularity: r.popularity }] : [];
	}));
	return { titles: toTitles(results), people: people.flat(), more: results.length >= 20 };
});
/** The first sixty, for a page that filters and sorts them itself. Seerr can't do that for a name. */
export async function searchMore(q: string) {
	const first = await searchAll(q);
	if (!first.more) return first;
	const rest = await Promise.all([2, 3].map((page) => searchAll(q, page).catch(() => null)));
	const all = [first, ...rest].filter((r) => r !== null);
	return { titles: oneOfEach(all.flatMap((r) => r.titles)), people: [...new Map(all.flatMap((r) => r.people).map((p) => [p.id, p])).values()], more: false };
}
export const searchTitles = async (q: string) => (await searchAll(q)).titles;
/** TMDB has many small companies by the same name. The ones with a logo are those that people mean. Seerr passes these on as TMDB wrote them. */
export const searchStudios = (q: string) => companiesKept.get(q.toLowerCase(), async () =>
	(await call<{ results: { id: number; name: string; logo_path?: string | null }[] }>('/search/company', { query: q, page: '1' })).results
		.filter((c) => c.logo_path && isCalled(c.name, q)).map((c) => ({ id: c.id, name: c.name, photo: picture('logo', c.logo_path), known: [] })));

const oneOfEach = (list: Title[]) => [...new Map(list.map((t) => [`${t.kind}-${t.id}`, t])).values()];

/** About a hundred, asked once an hour for everyone, so there is something to go through without asking again. */
export const trending = () => trendingKept.get('all', async () => {
	const page = async (n: number) => toTitles((await call<{ results: Result[] }>('/discover/trending', { page: String(n) })).results);
	const first = await gently('lists', () => page(1));
	const more = await Promise.all([2, 3, 4, 5].map((n) => page(n).catch(() => [])));
	return oneOfEach([...first, ...more.flat()]);
});

/** What is popular of what was made in one language, movies and shows in turn. */
export const popularIn = (language: string) => popularKept.get(language, async () => {
	const page = async (kind: Kind, n: number) => toTitles((await call<{ results: Result[] }>(`/discover/${kind === 'tv' ? 'tv' : 'movies'}/language/${encodeURIComponent(language)}`, { page: String(n) })).results.map((r) => ({ ...r, mediaType: kind })));
	const movies = await gently('lists', () => page('movie', 1));
	const [shows, ...second] = await Promise.all([page('tv', 1), ...(['movie', 'tv'] as const).map((kind) => page(kind, 2).catch(() => []))]);
	movies.push(...second[0]);
	shows.push(...second[1]);
	return oneOfEach(Array.from({ length: Math.max(movies.length, shows.length) }, (_, i) => [movies[i], shows[i]].filter(Boolean)).flat());
});

/** Titles that got an error, and until when they are passed over. Some are gone from TMDB for good. */
const noAnswer = new Map<string, number>();
export const isPassedOver = (kind: Kind, id: number) => (noAnswer.get(`${kind}-${id}`) ?? 0) > Date.now();
/** What TMDB suggests to people who like a title, best first. */
export const titlesLike = (kind: Kind, id: number) => alikeKept.get(`${kind}-${id}`, async () => toTitles((await gently('alike', () => call<{ results: Result[] }>(`/${kind}/${id}/recommendations`, { page: '1' }).catch((error) => {
	noAnswer.set(`${kind}-${id}`, Date.now() + 3_600_000);
	throw error;
}))).results.map((r) => ({ ...r, mediaType: kind }))));

// ---- Browsing, with everything Seerr can filter by.

export interface Genre { id: number; name: string }
export interface Service { id: number; name: string; logo: string }
const many = (kind: Kind) => (kind === 'tv' ? 'tv' : 'movies');

/** Somebody can have many rows of favorites on Home, so only a few of those are asked for at the same time. */
let inHand = 0;
const line: (() => void)[] = [];
async function inLine<T>(ask: () => Promise<T>): Promise<T> {
	if (inHand < 4) inHand++;
	else await new Promise<void>((go) => line.push(go));
	try {
		return await ask();
	} finally {
		// The next one takes over the place.
		const next = line.shift();
		if (next) next();
		else inHand--;
	}
}

/** Twenty titles that fit, and how many there are in all. `row` is for a row on Home, which nobody is waiting for. */
export const discover = (kind: Kind, query: Record<string, string>, page: number, row = false) => foundKept.get(`${kind} ${page} ${new URLSearchParams(query)}`, async () => {
	const ask = () => call<{ results: Result[]; totalResults?: number }>(`/discover/${many(kind)}`, { ...query, page: String(page) });
	const { results, totalResults } = await (row ? inLine(() => gently('favorites', ask)) : ask());
	return { titles: toTitles(results.map((r) => ({ ...r, mediaType: kind }))), total: totalResults ?? results.length };
});

/** The first page for a row that is on everybody's Home, so after an error it waits. */
export const discoverSoon = (kind: Kind, query: Record<string, string>) => soonKept.get(`${kind} ${new URLSearchParams(query)}`, async () => (await discover(kind, query, 1, true)).titles);

export const genresOf = (kind: Kind) => genresKept.get(kind, async () => (await call<Genre[]>(`/genres/${kind}`)).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));

/** Each genre with a picture of something popular, and no picture twice. Seerr asks TMDB for every one of them, so it is asked once a day. */
export const genrePictures = (kind: Kind = 'movie') => sliderKept.get(kind, async () => {
	const used = new Set<string>();
	return (await call<(Genre & { backdrops: string[] })[]>(`/discover/genreslider/${kind}`, {}, { timeout: 30_000 })).map(({ id, name, backdrops }) => {
		const path = backdrops.find((b) => !used.has(b)) ?? backdrops[0] ?? '';
		used.add(path);
		return { id, name, picture: picture('wide', path) };
	});
});

/** The country that streaming services are looked up for, as set in Seerr. */
export const homeCountry = () => countryKept.get('all', async () => {
	const s = await call<{ streamingRegion?: string; discoverRegion?: string }>('/settings/public');
	return [s.streamingRegion, s.discoverRegion].find((r) => /^[A-Z]{2}$/.test(r ?? '')) ?? 'US';
});
/** The services that have it in their subscription, in the country of this site. */
export async function streamsOf(d: Pick<Details, 'watchProviders'> | null): Promise<{ name: string; logo: string }[]> {
	if (!d?.watchProviders?.length) return [];
	const country = await homeCountry().catch(() => 'US');
	const all = (d.watchProviders.find((w) => w.iso_3166_1 === country)?.flatrate ?? []).toSorted((a, b) => (a.displayPriority ?? 999) - (b.displayPriority ?? 999));
	// "Kite" is enough without "Kite with Ads" and "Kite Amazon Channel".
	const own = all.filter((s) => !all.some((o) => o !== s && s.name.startsWith(`${o.name} `)));
	return own.filter((s, i) => own.findIndex((o) => o.name === s.name) === i).slice(0, 6).map((s) => ({ name: s.name, logo: picture('service', s.logoPath) }));
}
/** The best known first, as TMDB orders them. */
export const servicesIn = (kind: Kind, country: string) => servicesKept.get(`${kind}-${country}`, async () =>
	(await call<{ id: number; name: string; logoPath?: string | null; displayPriority?: number }[]>(`/watchproviders/${many(kind)}`, { watchRegion: country }))
		.sort((a, b) => (a.displayPriority ?? 999) - (b.displayPriority ?? 999)).map((s) => ({ id: s.id, name: s.name, logo: picture('service', s.logoPath) })));
const byName = (list: { code: string; name: string }[]) => list.filter((x) => x.code && x.name).sort((a, b) => a.name.localeCompare(b.name));
export const countries = () => placesKept.get('countries', async () => byName((await call<{ iso_3166_1: string; english_name: string }[]>('/watchproviders/regions')).map((r) => ({ code: r.iso_3166_1, name: r.english_name }))));
export const spokenLanguages = () => placesKept.get('languages', async () => byName((await call<{ iso_639_1: string; english_name: string }[]>('/languages')).map((l) => ({ code: l.iso_639_1, name: l.english_name })).filter((l) => l.code !== 'xx')));
export const searchKeywords = (q: string) => wordsKept.get(q.toLowerCase(), async () => (await call<{ results: { id: number; name: string }[] }>('/search/keyword', { query: q, page: '1' })).results.slice(0, 12).map(({ id, name }) => ({ id, name })));

// ---- People and studios.

interface Part extends Result { character?: string; job?: string; episodeCount?: number }
/** What somebody did for a title. */
export interface Credit { title: Title; /** The part they play, empty behind the camera. */ part: string; jobs: string[]; /** One evening as a guest, or as themselves. */ guest: boolean; /** On a talk show or as themselves, and nothing else. */ self: boolean }
export interface Person { name: string; born: string; died: string; /** Such as "Acting" or "Directing". */ field: string; bio: string; photo: string; credits: Credit[] }
export interface Studio { name: string; place: string; logo: string; /** Most popular first. */ titles: Title[] }

const TALK = [10763, 10767];
const isSelf = (c: Part) => c.mediaType === 'tv' && ((c.genreIds ?? []).some((g) => TALK.includes(g)) || /^(self|himself|herself|themselves)\b/i.test(c.character ?? ''));
const isGuest = (c: Part) => isSelf(c) || (c.mediaType === 'tv' && (c.episodeCount ?? 9) < 3);
/** Named in the credits without having worked on it. */
const THANKS = /^(special )?thanks$|^in memory of$/i;

export const personOf = (id: number) => peopleKept.get(String(id), async () => {
	const [p, all] = await Promise.all([
		call<Called & { birthday?: string | null; deathday?: string | null; knownForDepartment?: string; profilePath?: string | null; adult?: boolean }>(`/person/${id}`),
		call<{ cast?: Part[]; crew?: Part[] }>(`/person/${id}/combined_credits`)
	]);
	if (p.adult) throw new ServiceError('Not for here.');
	const credits = new Map<string, Credit>();
	const add = (list: Part[] = [], see: (c: Credit, p: Part) => void) => {
		for (const p of list) {
			const [title] = toTitles([p]);
			if (!title) continue;
			const key = `${title.kind}-${title.id}`;
			see(credits.get(key) ?? credits.set(key, { title, part: '', jobs: [], guest: true, self: true }).get(key)!, p);
		}
	};
	add(all.cast, (c, p) => {
		c.part ||= p.character ?? '';
		c.guest &&= isGuest(p);
		c.self &&= isSelf(p);
	});
	add(all.crew?.filter((p) => !THANKS.test(p.job ?? '')), (c, p) => {
		if (p.job && !c.jobs.includes(p.job)) c.jobs.push(p.job);
		c.guest = c.self = false;
	});
	return { name: namesOf(p)[0], born: p.birthday ?? '', died: p.deathday ?? '', field: p.knownForDepartment ?? '', bio: p.biography ?? '', photo: picture('portrait', p.profilePath), credits: [...credits.values()] };
});

/** A studio makes movies, a network has shows. They are numbered separately. */
export const studioOf = (kind: Kind, id: number) => studiosKept.get(`${kind}-${id}`, async () => {
	const page = (n: number) => call<{ studio?: Company; network?: Company; results: Result[] }>(kind === 'tv' ? `/discover/tv/network/${id}` : `/discover/movies/studio/${id}`, { page: String(n) });
	const first = await page(1);
	const more = await Promise.all([2, 3].map((n) => page(n).then((p) => p.results, () => [])));
	const about = first.studio ?? first.network;
	if (!about?.name) throw new ServiceError('Seerr doesn’t know that studio.');
	return { name: about.name, place: about.headquarters ?? '', logo: picture('logo', about.logoPath), titles: oneOfEach(toTitles([first.results, ...more].flat().map((r) => ({ ...r, mediaType: kind })))) };
});

const PAGES = 5;
/** The titles most people look for, so a typing mistake in one of them can be recognized. TMDB only finds what is spelled right. */
const wellKnown = () => knownKept.get('all', async () => {
	const pages = (['movies', 'tv'] as const).flatMap((kind) => Array.from({ length: PAGES }, (_, i) =>
		call<{ results: Result[] }>(`/discover/${kind}`, { page: String(i + 1) }).then((a) => toTitles(a.results.map((r) => ({ ...r, mediaType: kind === 'tv' ? 'tv' : 'movie' }))), () => [])));
	const all = (await Promise.all(pages)).flat();
	if (!all.length) throw new ServiceError('No titles arrived.');
	return all;
});

/** Titles outside the library that were probably meant, when the words as typed find little or nothing. */
export async function nearTitles(q: string): Promise<Title[]> {
	const query = normalise(q);
	if (query.length < 4) return [];
	const near = (list: Title[], limit: number) => nearest(query, new Map(list.map((t) => [`${t.kind}-${t.id}`, t])).values(), (t) => normalise(t.title), limit);
	const known = near([...await trending().catch(() => []), ...await wellKnown().catch(() => [])], 3);
	// That list is a day old, so where they stand is asked again.
	if (known.length) return Promise.all(known.map((t) => titleDetails(t.kind, t.id).then((d) => toTitle(d, t.kind), () => t)));
	// The mistake is likely in one word, or near the end: look without it, and keep what comes close.
	const words = query.split(' ');
	const tries = words.length > 1 ? words.map((_, i) => words.toSpliced(i, 1).join(' ')).filter((t) => t.length > 2).slice(0, 4) : [query.slice(0, -2), query.slice(0, Math.ceil(query.length / 2))].filter((t) => t.length > 2);
	return near((await Promise.all(tries.map((t) => searchTitles(t).catch(() => [])))).flat(), 5);
}

export const titleDetails = (kind: Kind, id: number) => detailsKept.get(`${kind}-${id}`, async () => {
	const d = await call<Details>(`/${kind}/${id}`);
	if (kind === 'tv') learnShow(id, d);
	else partOfSeries.set(id, d.collection?.id ?? 0);
	return d;
});

// ---- Movies that belong together.

export interface Series { id: number; name: string; /** What it is about, and a wide picture of it. */ text: string; backdrop: string; titles: Title[] }
/** Which series a movie is in, and zero for none. That hardly ever changes, so it is kept until a restart. Searches don't say it. */
const partOfSeries = new Map<number, number>();
const knownSeries = new Map<number, { name: string; movies: number[] }>();
/** "Home Alone Collection" is what TMDB says, and "Home Alone series" is what people say. */
export const seriesName = (name: string) => {
	const own = name.replace(/\s*[-–(\[]*\s*collection\s*[)\]]*$/i, '').trim() || name;
	return /(series|saga|trilogy|universe|films)$/i.test(own) ? own : `${own} series`;
};
/** A series with its movies in the order they came out. Those without a date come last. */
export const series = (id: number) => seriesKept.get(String(id), async () => {
	const { name, parts, overview, backdropPath } = await call<{ name: string; parts: Result[]; overview?: string; backdropPath?: string | null }>(`/collection/${id}`);
	const titles = toTitles(parts.map((r) => ({ ...r, mediaType: 'movie' as const }))).sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
	for (const t of titles) partOfSeries.set(t.id, id);
	knownSeries.set(id, { name: seriesName(name), movies: titles.map((t) => t.id) });
	return { id, name: seriesName(name), text: overview ?? '', backdrop: picture('backdrop', backdropPath), titles };
});
/** Where a movie is in its series, as far as that is known. A series of one isn't one. */
export function placeInSeries(movie: number): Place | undefined {
	const id = partOfSeries.get(movie);
	const s = id ? knownSeries.get(id) : undefined;
	return s && s.movies.length > 1 && s.movies.includes(movie) ? { id: id!, name: s.name, at: s.movies.indexOf(movie), of: s.movies.length } : undefined;
}
/** Movies to look up for that, never more than four at a time for everybody together. What was typed last goes first. */
const movieLooks = new Map<number, { done: Promise<void>; finish: () => void }>();
const movieQueue: number[] = [];
/** These couldn't be looked up, and rest for a while. */
const movieRests = new Map<number, number>();
let lookers = 0;
async function lookUpMovie(id: number): Promise<void> {
	// One movie tells about all the others of its series.
	if (!partOfSeries.has(id)) await titleDetails('movie', id);
	const s = partOfSeries.get(id);
	if (s && !knownSeries.has(s)) await series(s);
}
async function nextMovies(): Promise<void> {
	if (lookers >= 4) return;
	lookers++;
	for (let id = movieQueue.pop(); id !== undefined; id = movieQueue.pop()) {
		await lookUpMovie(id).catch(() => movieRests.set(id!, Date.now()));
		movieLooks.get(id)?.finish();
		movieLooks.delete(id);
	}
	lookers--;
}
/** Looks up which series these are in, and waits for that no longer than `wait`. What takes longer is known the next time. */
export async function knowSeries(movies: number[], wait: number, most = 80): Promise<void> {
	const due = movies.filter((id) => {
		const s = partOfSeries.get(id);
		return (s === undefined || (s && !knownSeries.has(s))) && Date.now() - (movieRests.get(id) ?? -Infinity) > PAUSE * 60_000;
	}).slice(0, most);
	if (!due.length) return;
	const all = due.toReversed().map((id) => {
		const now = movieLooks.get(id);
		if (now) return now.done;
		const { promise: done, resolve: finish } = Promise.withResolvers<void>();
		movieLooks.set(id, { done, finish });
		movieQueue.push(id);
		// Somebody who types on leaves a lot behind.
		if (movieQueue.length > 100) {
			const old = movieQueue.shift()!;
			movieLooks.get(old)?.finish();
			movieLooks.delete(old);
		}
		return done;
	});
	for (let i = 0; i < 4; i++) void nextMovies();
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([Promise.all(all), new Promise((go) => (timer = setTimeout(go, wait)))]);
	clearTimeout(timer);
}

/** Shows to look up, a few at a time. Lists of titles don't say whether a show goes on. */
const toLook = new Map<number, { done: Promise<void>; finish: () => void }>();
const queue: number[] = [];
/** Until when nobody asks again about one that had no answer. */
const noRun = new Map<number, number>();
let looking = 0;
async function lookUp() {
	looking++;
	for (let id; (id = queue.shift()); ) {
		if (!resting('runs')) await gently('runs', async () => learnShow(id!, await call<Details>(`/tv/${id}`))).catch(() => noRun.set(id!, Date.now() + 3_600_000));
		toLook.get(id)?.finish();
		toLook.delete(id);
	}
	looking--;
}
/**
 * Finds out which of these shows go on. Waits for those that nobody knows anything about, but not for long.
 * `logos` also asks again about shows that were looked up before their networks were kept.
 */
export async function knowRuns(ids: number[], wait: number, logos = false): Promise<void> {
	const due = ids.filter((id) => (isStale(id) || (logos && !networksOf(id))) && (noRun.get(id) ?? 0) < Date.now());
	if (!due.length || !seerrReady() || resting('runs')) return;
	for (const id of due) {
		if (toLook.has(id)) continue;
		let finish = () => {};
		const done = new Promise<void>((go) => (finish = go));
		toLook.set(id, { done, finish });
		queue.push(id);
	}
	const unknown = due.filter((id) => runOf(id) === undefined).map((id) => toLook.get(id)!.done);
	while (looking < 4 && queue.length) void lookUp();
	if (!unknown.length) return;
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([Promise.all(unknown), new Promise((go) => (timer = setTimeout(go, wait)))]);
	clearTimeout(timer);
}

/** Whether any of these has to be looked up still. */
export const lookingUp = (ids: number[]) => ids.some((id) => toLook.has(id) && runOf(id) === undefined);

/** Every episode of a season, by TMDB or TVDB, whichever Seerr goes by. */
export const seasonEpisodes = (id: number, season: number) => episodesKept.get(`${id}-${season}`, async () =>
	((await call<{ episodes?: { episodeNumber: number; name?: string; airDate?: string | null }[] }>(`/tv/${id}/season/${season}`, {}, { timeout: 20_000 })).episodes ?? [])
		.filter((e) => e.episodeNumber > 0).map((e) => ({ number: e.episodeNumber, title: e.name ?? '', date: e.airDate ?? '' })));

/** What critics and the audience think by Rotten Tomatoes, as far as Seerr finds the title there. */
export const rottenTomatoes = (kind: Kind, id: number): Promise<Rating[]> =>
	rottenKept.get(`${kind}-${id}`, async () => {
		const found = await call<{ criticsScore?: number; audienceScore?: number; url?: string }>(`/${kind}/${id}/ratings`).catch((error) => {
			// There are none, and there won't be any soon. Anything else is asked again.
			if (error instanceof ServiceError && error.status === 404) return null;
			throw error;
		});
		const href = /^https:\/\/www\.rottentomatoes\.com\/[\w/.-]+$/.test(found?.url ?? '') ? found!.url! : '';
		return ([['Rotten Tomatoes', found?.criticsScore], ['Audience', found?.audienceScore]] as const).flatMap(([name, n]) => (n && n > 0 && n <= 100 ? [{ name, value: `${Math.round(n)}%`, href }] : []));
	});

export const inLibrary = (kind: Kind, id: number, sections: string[]) => findByGuid(kind === 'movie' ? 'movie' : 'show', `tmdb://${id}`, sections);

/** Whether the server has any of it, in a library this person may not even see. */
export const isHere = (t: Title) => {
	const s = t.media?.status;
	return s === MEDIA.partial || s === MEDIA.available || onServer(t.kind === 'movie' ? 'movie' : 'show', t.id, t.title, Number(t.year));
};
/** Whether nothing stands in the way of asking for it: not here, not asked for, not blocked, and already out. */
export const isUnclaimed = (t: Title) => !isHere(t) && ![MEDIA.pending, MEDIA.processing, MEDIA.blocked].some((s) => s === t.media?.status) && !requestsFor(t.kind, t.id).length && t.date !== '' && !notOutYet(t.date);

export function tmdbId(guids: string): number | null {
	const found = guids.match(/(?:^| )tmdb:\/\/(\d+)/);
	return found ? Number(found[1]) : null;
}

// ---- Changing things.

export type Outcome = { ok: boolean; message: string };

/** For several requests in a row. What they changed is read once, at the end. */
export async function asOne<T>(work: () => Promise<T>): Promise<T> {
	asking++;
	try {
		return await work();
	} finally {
		await refreshAfterChange();
		if (!--asking) heard();
	}
}

/** What an account had before this app changed it, and what this app gave it last. Null when that isn't certain. */
export interface Before { permissions: number; given: number | null }
/**
 * Makes one account's permissions fit the rules, or gives back what it had when there are none. `keep` stores what was
 * there before the first change. Nothing can be changed for somebody who is above the rules.
 */
export async function givePermissions(account: number, rules: Rules | null, kept: Before | undefined, keep: (was: Before) => void): Promise<'changed' | 'same' | 'above'> {
	const at = `/user/${account}/settings/permissions`;
	const { permissions: now } = await call<{ permissions: number }>(at);
	if (isAboveRules(now)) return 'above';
	const before = kept ? followed(kept.permissions, kept.given, now) : now;
	const wanted = rules ? permissionsFor(now, before, rules) : givenBack(now, before);
	if (wanted === now) {
		if (kept && (kept.permissions !== before || kept.given !== now)) keep({ permissions: before, given: now });
		return 'same';
	}
	// Seerr may take it and not get to say so.
	keep({ permissions: before, given: null });
	await call(at, {}, { method: 'POST', body: { permissions: wanted } });
	keep({ permissions: before, given: wanted });
	accountsKept.clear();
	return 'changed';
}

/**
 * Asks for a title under the person's own account, so Seerr applies their limits and approval rules.
 * `approve` is for a request that fits what an admin lets through by itself. `skip` says that another movie may still work, and `taken` that somebody else was first.
 */
export async function ask(account: Account, kind: Kind, id: number, seasons: number[], approve = false, more = false): Promise<Outcome & { approved?: boolean; skip?: boolean; taken?: boolean }> {
	asking++;
	try {
		const made = await call<Partial<Request>>('/request', {}, {
			method: 'POST', as: account.id, timeout: 20_000,
			body: { mediaType: kind, mediaId: id, ...(kind === 'tv' ? { seasons } : {}) }
		});
		if (!made?.id) return { ok: false, message: 'Those seasons are already on their way.' };
		let waiting = made.status === REQUEST.pending;
		let late = false;
		if (waiting && approve)
			try {
				await call(`/request/${made.id}/approve`, {}, { method: 'POST', timeout: 30_000 });
				waiting = false;
			} catch (error) {
				console.error('A request could not be approved by itself:', error instanceof Error ? error.message : error);
				// Seerr goes on after we stop waiting. Unless it said no, this one still counts, or it would get round the limit.
				late = !(error instanceof ServiceError && error.status);
				const now = await call<Request>(`/request/${made.id}`).catch(() => null);
				waiting = !now || now.status === REQUEST.pending;
			}
		for (const kept of [detailsKept, seriesKept, quotaKept]) kept.clear();
		if (!more) await refreshAfterChange();
		return { ok: true, approved: !waiting || late, message: waiting ? 'Requested. It’s waiting for approval.' : 'Requested and approved.' };
	} catch (error) {
		console.error('A request failed:', error instanceof Error ? error.message : error);
		if (error instanceof ServiceError) {
			if (error.status === 409) return { ok: false, skip: true, taken: true, message: 'Someone has already asked for this one.' };
			if (error.status === 403 && /quota/i.test(error.detail)) return { ok: false, message: 'You’ve reached your request limit for now. Try again in a few days.' };
			if (error.status === 403 && /block|blacklist/i.test(error.detail)) return { ok: false, skip: true, message: 'This one can’t be requested.' };
			if (error.status === 403) return { ok: false, message: 'Your account isn’t allowed to request this.' };
		}
		return { ok: false, message: 'Requests aren’t working right now. Please try again in a few minutes.' };
	} finally {
		if (!--asking) heard();
	}
}

/** People can take back their own request until it is approved. Seerr checks this too. */
export async function takeBack(account: Account, requestId: number): Promise<Outcome> {
	const r = snapshot.list.find((x) => x.id === requestId);
	if (!r || r.requestedBy.id !== account.id || !isPending(r)) return { ok: false, message: 'That request can’t be cancelled any more.' };
	return change(() => call(`/request/${r.id}`, {}, { method: 'DELETE', as: account.id }), 'Request cancelled.');
}

// ---- Titles that nobody may ask for. Seerr keeps the list, so it counts there too.

export interface Blocked { kind: Kind; id: number; title: string; by: { id: number; name: string } | null; at: number }
interface BlockedRow { tmdbId: number; mediaType: Kind; title?: string | null; createdAt: string; user?: { id: number; displayName?: string } | null }
/** Before Seerr 3 it had another name. */
async function blocklist<T>(rest: string, params: Record<string, string>, options: Parameters<typeof call>[2] = {}): Promise<T> {
	try {
		return await call<T>(`/blocklist${rest}`, params, options);
	} catch (error) {
		// Nothing found can also mean that the title isn't on the list, and then the other name says the same.
		if (!(error instanceof ServiceError && error.status === 404)) throw error;
		return call<T>(`/blacklist${rest}`, params, options);
	}
}
/** What somebody blocked, and not the many that Seerr can block by their keywords. */
export const blockedTitles = (): Promise<Blocked[]> =>
	blockedKept.get('', async () =>
		(await blocklist<{ results: BlockedRow[] }>('', { take: '500', skip: '0', filter: 'manual' })).results.map((b) => ({
			kind: b.mediaType, id: b.tmdbId, title: b.title ?? '', by: b.user ? { id: b.user.id, name: (b.user.displayName ?? '').split('@')[0] } : null, at: Date.parse(b.createdAt)
		}))
	);
/** A scan of the library can change what Seerr says about a title that is partly here, and the list stays. */
export const isBlocked = async (kind: Kind, id: number) => (await blockedTitles().catch(() => [])).some((b) => b.kind === kind && b.id === id);

/** Every list may say how this title stands. What is known about the other titles stays. */
function forgetLists(kind: Kind, id: number) {
	detailsKept.drop(`${kind}-${id}`);
	for (const kept of [blockedKept, seriesKept, searchesKept, trendingKept, popularKept, soonKept, knownKept, alikeKept, foundKept, newKept, peopleKept, studiosKept]) kept.clear();
}
export async function block(kind: Kind, id: number, title: string, account: number) {
	try {
		await blocklist('', {}, { method: 'POST', body: { tmdbId: id, mediaType: kind, title, user: account }, timeout: 20_000 }).catch((error) => {
			// Somebody did it a moment ago.
			if (!(error instanceof ServiceError && error.status === 412)) throw error;
		});
	} finally {
		forgetLists(kind, id);
		await refreshAfterChange();
	}
}
export async function allowAgain(kind: Kind, id: number) {
	try {
		await blocklist(`/${id}`, { mediaType: kind }, { method: 'DELETE', timeout: 20_000 }).catch((error) => {
			if (!(error instanceof ServiceError && error.status === 404)) throw error;
		});
	} finally {
		forgetLists(kind, id);
		await refreshAfterChange();
	}
}

/** Takes requests away for good, whoever asked. The caller checks that this is right. */
export async function removeRequests(ids: number[]) {
	try {
		for (const id of ids) await call(`/request/${id}`, {}, { method: 'DELETE', timeout: 20_000 });
	} finally {
		detailsKept.clear();
		await refreshAfterChange();
	}
}

/**
 * Makes a title that was deleted, or a season of it, free to be asked for again. What still waits for approval stays.
 * True when Seerr has to look at the library itself to see the rest.
 */
export async function resetTitle(kind: Kind, tmdb: number, { files, season, here }: { files: boolean; season?: number; /** Its number in the Sonarr or Radarr it was deleted from. */ here?: number }): Promise<boolean> {
	const media = (await call<Details>(`/${kind}/${tmdb}`, {}, { timeout: 20_000 })).mediaInfo;
	if (!media?.id) return false;
	// Seerr sent it to another Sonarr or Radarr than the one it was deleted from, and that one goes on with it.
	if (media.externalServiceId && here && media.externalServiceId !== here) return files;
	let changed = false;
	const change = (path: string, method: string, body?: object) => ((changed = true), call(path, {}, { method, body, timeout: 20_000 }));
	try {
		const requests = media.requests ?? [];
		const over = requests.filter((r) => !r.is4k && (r.status === REQUEST.approved || r.status === REQUEST.failed) && (season === undefined || (r.seasons?.length && r.seasons.every((s) => s.seasonNumber === season))));
		for (const r of over) await change(`/request/${r.id}`, 'DELETE');
		const was = (status?: number) => status === MEDIA.partial || status === MEDIA.available;
		// Before Seerr 3.1, forgetting a blocked title also takes it off the block list.
		if (!files || media.status === MEDIA.blocked) return false;
		if (kind === 'movie') {
			if (was(media.status)) await change(`/media/${media.id}/unknown`, 'POST', { is4k: false });
			return false;
		}
		const here = media.seasons?.filter((s) => was(s.status)) ?? [];
		if (season !== undefined) return here.some((s) => s.seasonNumber === season);
		if (!was(media.status) && !here.length) return false;
		// Seerr can only forget all of it, with every request.
		if (requests.some((r) => r.is4k || r.status === REQUEST.pending) || (media.status4k ?? MEDIA.unknown) !== MEDIA.unknown) return true;
		await change(`/media/${media.id}`, 'DELETE');
		return false;
	} finally {
		if (changed) {
			detailsKept.clear();
			await refreshAfterChange();
		}
	}
}

/** Seerr compares everything with the library once a night. After something was deleted it does that sooner, once Plex or Jellyfin has noticed. */
let checking: ReturnType<typeof setTimeout> | undefined;
export function checkLibrarySoon() {
	clearTimeout(checking);
	checking = setTimeout(() => void call('/settings/jobs/availability-sync/run', {}, { method: 'POST' }).catch((error) => console.error('Seerr could not check the library:', error instanceof Error ? error.message : error)), 10 * 60_000).unref();
}

/** Seerr looks at Radarr once a day. After a movie was added it does that now, so its page doesn't offer to ask for it. */
export const scanRadarrNow = () => void call('/settings/jobs/radarr-scan/run', {}, { method: 'POST' }).catch((error) => console.error('Seerr could not look at Radarr:', error instanceof Error ? error.message : error));

/** Whether somebody may only ask for so many seasons in Seerr. */
export const hasShowLimit = async (account: number) => Boolean((await call<{ tv?: { limit?: number } }>(`/user/${account}/quota`)).tv?.limit);

interface Server { id: number; is4k: boolean; isDefault: boolean; activeProfileId: number; activeDirectory?: string; activeAnimeProfileId?: number | null; activeAnimeDirectory?: string | null }
/** Where Seerr puts shows, and in which quality. */
export const usualSonarr = async () => (await call<Server[]>('/service/sonarr')).find((s) => s.isDefault && !s.is4k) ?? null;
/** The same for movies. */
export const usualRadarr = async () => (await call<Server[]>('/service/radarr')).find((s) => s.isDefault && !s.is4k) ?? null;
/** How many seasons somebody may ask for in Seerr. Without a limit there is no number. */
export const showQuota = async (account: number) => (await call<{ tv?: Quota }>(`/user/${account}/quota`)).tv ?? {};
export interface Quota { limit?: number; used?: number; remaining?: number; days?: number; restricted?: boolean }
/** The same for movies and shows, for showing it. */
export const quotas = (account: number) => quotaKept.get(String(account), () => call<{ movie?: Quota; tv?: Quota }>(`/user/${account}/quota`));
export interface Qualities { server: number; usual: number; list: { id: number; name: string }[] }

/** The qualities a waiting request can get, from the server that will download it. */
export function qualitiesFor(r: Request): Promise<Qualities> {
	const at = `/service/${r.type === 'movie' ? 'radarr' : 'sonarr'}`;
	return qualitiesKept.get(`${at} ${r.is4k ?? false} ${r.serverId ?? ''}`, async () => {
		const servers = await call<Server[]>(at);
		const server = servers.find((s) => s.id === r.serverId) ?? servers.find((s) => s.isDefault && s.is4k === (r.is4k ?? false));
		if (!server) throw new ServiceError('Seerr has no server for this.');
		const { profiles } = await call<{ profiles: { id: number; name: string }[] }>(`${at}/${server.id}`);
		return { server: server.id, usual: server.activeProfileId, list: profiles };
	});
}

/** What the person who decides has to know. `cut` is when the request now has only the chosen seasons, and still waits. */
class Told extends ServiceError {
	constructor(message: string, readonly cut = false) {
		super(message);
	}
}
const CUT = 'Seerr didn’t answer in time. The request still waits, with only the seasons you picked.';
const UNSURE = 'Seerr didn’t answer in time. Look at the request again in a few minutes.';
const CUT_FOR_GOOD = 'That didn’t work. Only the seasons you picked are left in the request. The others can be asked for again.';
const UNKNOWN = 'That didn’t work. Look at the request again in a few minutes.';
/** How long it gets for a change, and how long it's looked whether it did it after all. */
const [PATIENCE, LOOKING] = [20_000, 15_000];
/** Requests for which Seerr may still be at work, and until when nothing else is changed there. */
const unsure = new Map<number, number>();
const UNSURE_FOR = 5 * 60_000;
const doubt = (id: number) => void unsure.set(id, Date.now() + UNSURE_FOR);

/** Without an answer from Seerr itself it may still do it, also much later. */
const unanswered = (error: unknown) => !(error instanceof ServiceError) || !error.status || (error.status >= 502 && error.status <= 504);
const readRequest = (id: number) => call<Request>(`/request/${id}`);
const seasonsIn = (r: Request) => (r.seasons ?? []).map((s) => s.seasonNumber);
async function became(id: number, good: (now: Request) => boolean): Promise<boolean> {
	for (const end = Date.now() + LOOKING; ; ) {
		const now = await readRequest(id).catch(() => null);
		if (now && good(now)) return true;
		if (Date.now() >= end) return false;
		await new Promise((done) => setTimeout(done, 1500));
	}
}

/**
 * Changes the quality, and keeps only these seasons. Without either, that stays as it is. Seerr empties whatever is left out, so the
 * rest goes back as it came. Seasons that are taken out are free again, and don't count for anyone's limit. It answers with a way back,
 * for when Seerr refuses to approve it. That is never used while Seerr may still be approving, because then the others would be approved too.
 */
async function prepare(r: Request, profile: number, seasons: number[]): Promise<() => Promise<void>> {
	const all = seasonsIn(r);
	const q = profile ? await qualitiesFor(r) : null;
	if (q && !q.list.some((x) => x.id === profile)) throw new ServiceError('That quality isn’t there anymore.');
	const write = (keep: number[], server = r.serverId, quality = r.profileId) => call(`/request/${r.id}`, {}, {
		method: 'PUT', timeout: PATIENCE,
		body: {
			mediaType: r.type, serverId: server ?? undefined, profileId: quality ?? undefined, rootFolder: r.rootFolder ?? undefined, languageProfileId: r.languageProfileId ?? undefined, tags: r.tags ?? undefined,
			...(r.type === 'tv' ? { seasons: keep } : {})
		}
	});
	const kept = (now: Request) => !seasons.length || (seasonsIn(now).length > 0 && seasonsIn(now).every((n) => seasons.includes(n)));
	const whole = (now: Request) => all.every((n) => seasonsIn(now).includes(n));
	const back = async () => {
		if (!seasons.length) return;
		const before = await readRequest(r.id).catch(() => null);
		if (before && (before.status !== REQUEST.pending || whole(before))) return;
		if (before) await write(all).catch((error) => {
			console.error('The seasons of a request could not be put back:', error instanceof Error ? error.message : error);
			if (unanswered(error)) doubt(r.id);
		});
		const after = await readRequest(r.id).catch(() => null);
		if (!after || !whole(after)) throw new Told(after ? CUT_FOR_GOOD : UNKNOWN, true);
	};
	try {
		await write(seasons.length ? seasons : all, q?.server, q ? profile : undefined);
	} catch (error) {
		if (!unanswered(error)) {
			await back();
			throw error;
		}
		if (!(await became(r.id, (now) => kept(now) && (!profile || now.profileId === profile)))) {
			doubt(r.id);
			throw new Told(UNSURE);
		}
	}
	if (seasons.length) {
		// Seerr can also say that it went well and change nothing.
		const now = await readRequest(r.id).catch(() => null);
		if (now?.status !== REQUEST.pending || !kept(now)) {
			await back();
			throw new ServiceError('The request didn’t change as it should.');
		}
	}
	return back;
}

interface Choice { profile?: number; /** Approves only those. */ seasons?: number[]; /** The seasons that were on the page. */ shown?: number[]; /** Right before something changes. Until then somebody else may have decided. */ going?: () => void }
/** Admins only; the pages that call this check the role. One at a time for each request, and by how it is then. */
export const decide = (id: number, choice: 'approve' | 'decline' | 'retry', { profile = 0, seasons = [], shown, going }: Choice = {}): Promise<Outcome & { cut?: boolean }> =>
	inTurn(`request ${id}`, () => change(async () => {
		const wanted = choice === 'decline' ? REQUEST.declined : REQUEST.approved;
		let back: (() => Promise<void>) | null = null;
		if (choice !== 'retry') {
			const now = await readRequest(id);
			if (now.status !== REQUEST.pending) throw new ServiceError('The request changed.');
			if ((unsure.get(id) ?? 0) > Date.now()) throw new Told('Seerr is still busy with this request. Try again in a few minutes.');
			unsure.delete(id);
			if (seasons.some((n) => !seasonsIn(now).includes(n)) || (choice === 'approve' && shown && seasonsIn(now).some((n) => !shown.includes(n)))) throw new ServiceError('The request changed.');
			going?.();
			if (choice === 'approve' && (profile || seasons.length)) back = await prepare(now, profile, seasons);
		}
		try {
			await call(`/request/${id}/${choice}`, {}, { method: 'POST', ...(choice === 'retry' ? {} : { timeout: PATIENCE }) });
		} catch (error) {
			if (choice === 'retry') throw error;
			if (unanswered(error)) {
				if (await became(id, (now) => now.status === wanted)) return;
				doubt(id);
				throw new Told(seasons.length ? CUT : UNSURE, seasons.length > 0);
			}
			if ((await readRequest(id).catch(() => null))?.status === wanted) return;
			await back?.();
			throw error;
		}
	}, { approve: 'Approved.', decline: 'Declined.', retry: 'Trying again.' }[choice]));

async function change(work: () => Promise<unknown>, done: string): Promise<Outcome & { cut?: boolean }> {
	try {
		await work();
		await refreshAfterChange();
		return { ok: true, message: done };
	} catch (error) {
		console.error('A request could not be changed:', error instanceof Error ? error.message : error);
		await refreshAfterChange();
		if (error instanceof Told) return { ok: false, message: error.message, cut: error.cut };
		return { ok: false, message: 'That didn’t work. It may have changed in the meantime.' };
	}
}
