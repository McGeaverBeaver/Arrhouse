import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { bioOf, castOf, crewOf, episodeName, NETWORKS, PEOPLE as TROUPE, studioOf, STUDIOS, TITLES, type Title } from './titles.ts';

/**
 * Everything the app would otherwise ask of Plex, Sonarr, Radarr, Seerr and the rest, answered from memory. One copy
 * belongs to one visitor, so whatever they approve, delete or stop happens here and nowhere else.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const GB = 1e9;
const start = Date.now();
const seconds = (at: number) => Math.floor(at / 1000);
const iso = (at: number) => new Date(at).toISOString();
/** An hour of a day from now, by the clock of the server. */
const on = (days: number, hour: number, minute = 0) => {
	const d = new Date(start);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour, minute).getTime();
};

const HOUSE = 'http://192.168.1.10';
/** Where each service is, as it is shown under Connections. */
export const PLACES = { plex: `${HOUSE}:32400`, sonarr: `${HOUSE}:8989`, radarr: `${HOUSE}:7878`, seerr: `${HOUSE}:5055`, tautulli: `${HOUSE}:8181`, sabnzbd: `${HOUSE}:8080`, prunerrxt: `${HOUSE}:3000`, opendvr: `${HOUSE}:8089`, opnsense: `${HOUSE}:8443` };
export const keyFor = (id: string) => (id === 'opendvr' ? 'odvr_demo' : 'demo');
/** The made-up apps and people are at the demo’s own domain. Demo.svelte keeps clicks on them inside. */
export const DOMAIN = 'arrhouse.app';
export const SIGN_IN = `https://auth.${DOMAIN}/application/o/arrhouse/`;

export interface Person { sub: string; name: string; email: string; groups: string[]; plex: number; may: number }
/** The first is the owner of everything. The last two only use Plex. */
export const PEOPLE: Person[] = [
	{ sub: 'alex', name: 'Alex Morgan', email: 'alex@arrhouse.app', groups: ['admins', 'family'], plex: 1, may: 2 },
	{ sub: 'dana', name: 'Dana Reed', email: 'dana@arrhouse.app', groups: ['friends'], plex: 5, may: 32 | 512 },
	{ sub: 'sam', name: 'Sam Ellis', email: 'sam@arrhouse.app', groups: ['family'], plex: 6, may: 32 | 128 },
	{ sub: '', name: 'Nina Park', email: 'nina@arrhouse.app', groups: [], plex: 7, may: 32 },
	{ sub: '', name: 'Jo Winters', email: 'jo@arrhouse.app', groups: [], plex: 8, may: 32 }
];
/** Who is at the pretend sign-in pages. */
let atDoor = PEOPLE[0];
export const comeAs = (name: string) => void (atDoor = PEOPLE.find((p) => p.name === name) ?? PEOPLE[0]);

// ---- The titles, with a number for each service.

interface Known extends Title { n: number; key: string; tmdb: number; tvdb: number; date: number }
const ALL: Known[] = TITLES.map((t, n) => ({ ...t, n, key: String(101 + n), tmdb: 1001 + n, tvdb: 2001 + n, date: t.soon ? start + t.soon * DAY : start - (t.age * 365 + 30 + ((n * 37) % 200)) * DAY }));
const called = (art: string) => ALL.find((t) => t.art === art)!;
const year = (t: Known) => new Date(t.date).getFullYear();
const day = (at: number) => iso(at).slice(0, 10);

/** Shows with new episodes this week, one of them already there today: the next episode of the last season, in how many days, and when. */
const AIRING: Record<string, [next: number, days: number, hour: number]> = {
	foxes: [6, 0, 19], maple: [5, 1, 20], signal: [4, 2, 21], kitchen: [7, 3, 20], radio: [5, 4, 22], snail: [9, 5, 18], ferry: [6, 0, 0],
	copper: [3, 3, 21], circus: [6, 6, 17], bearup: [8, 1, 19], weather: [5, 3, 18], clock: [3, 4, 21]
};
interface Episode { id: number; season: number; number: number; title: string; at: number }
const episodeId = (t: Known, season: number, number: number) => (t.n + 1) * 10_000 + season * 100 + number;
const episodesOf = (t: Known): Episode[] =>
	t.seasons.flatMap((count, s) => Array.from({ length: count }, (_, e) => {
		const airs = s === t.seasons.length - 1 ? AIRING[t.art] : undefined;
		const at = airs ? on(airs[1] + (e + 1 - airs[0]) * 7, airs[2]) : on(-(t.seasons.length - s) * 300 + e * 7 - 40, 20);
		return { id: episodeId(t, s + 1, e + 1), season: s + 1, number: e + 1, title: episodeName(t.n, s + 1, e + 1), at };
	}));
const EPISODES = new Map(ALL.filter((t) => t.kind === 'tv').map((t) => [t.n, episodesOf(t)]));
const episodes = (t: Known) => EPISODES.get(t.n) ?? [];
const aired = (e: Episode) => e.at < Date.now();

// ---- What Sonarr and Radarr have.

const PROFILES = [{ id: 4, name: 'HD 1080p' }, { id: 6, name: 'Ultra HD 4K' }];
interface Copy { id: number; size: number; quality: string; at: number; from: string; languages?: Named[] }
interface Named { id: number; name: string }
const LANGUAGES: Named[] = [[1, 'English'], [2, 'French'], [3, 'Spanish'], [4, 'German'], [5, 'Italian'], [8, 'Japanese'], [18, 'Portuguese']].map(([id, name]) => ({ id: Number(id), name: String(name) }));
const QUALITIES: Named[] = [[4, 'HDTV-720p'], [5, 'WEBDL-720p'], [9, 'HDTV-1080p'], [3, 'WEBDL-1080p'], [7, 'Bluray-1080p'], [18, 'WEBDL-2160p'], [19, 'Bluray-2160p']].map(([id, name]) => ({ id: Number(id), name: String(name) }));
const tags = [{ id: 1, label: 'family' }, { id: 2, label: 'keep' }];
/** What can be set for one title, under the names of Sonarr and Radarr. */
const SETS = ['monitorNewItems', 'seriesType', 'seasonFolder', 'minimumAvailability', 'tags'] as const;
type Chosen = Partial<Record<(typeof SETS)[number], unknown>>;
/** `files` goes by the number of an episode, or 0 for a movie. */
interface Kept { t: Known; monitored: boolean; profile: number; added: number; files: Map<number, Copy>; off: Set<number>; renamed: boolean; root: string; set: Chosen; /** A file in its folder that nobody added yet. */ stray: boolean }
const shelf = new Map<number, Kept>();
let lastFile = 700;
const quality = (profile: number) => (profile === 6 ? 'Bluray-2160p' : 'Bluray-1080p');
const sizeOf = (t: Known, profile: number) => Math.round(t.minutes * (profile === 6 ? 0.21 : 0.075) * (0.85 + ((t.n * 13) % 30) / 100) * (t.kind === 'tv' ? 0.6 : 1) * 100) * 1e7;
const fresh = (t: Known) => ({ root: t.kind === 'tv' ? '/data/tv' : '/data/movies', stray: false, set: (t.kind === 'tv' ? { monitorNewItems: 'all', seriesType: 'standard', seasonFolder: true, tags: [] } : { minimumAvailability: 'released', tags: [] }) as Chosen });
function keep(t: Known, added = Date.now(), profile = t.n % 5 === 0 && t.kind === 'movie' ? 6 : 4): Kept {
	const k = { t, monitored: true, profile, added, files: new Map(), off: new Set<number>(), renamed: t.n % 3 !== 0, ...fresh(t) };
	shelf.set(t.n + 1, k);
	return k;
}
const fileFor = (k: Kept, at: number): Copy => ({ id: ++lastFile, size: sizeOf(k.t, k.profile), quality: k.t.kind === 'tv' ? 'WEBDL-1080p' : quality(k.profile), at, from: `got-${lastFile}` });
for (const t of ALL) {
	if (t.added === undefined) continue;
	const k = keep(t, start - t.added * DAY - 2 * HOUR);
	for (const e of t.kind === 'movie' ? [{ id: 0, at: 0 }] : episodes(t)) if (e.at < start - 6 * HOUR || e.at === on(0, 0)) k.files.set(e.id, fileFor(k, t.kind === 'movie' ? k.added : Math.max(k.added, Math.min(e.at + 6 * HOUR, start - HOUR))));
}
// A few that somebody is still waiting for.
for (const art of ['deep', 'tin', 'carto', 'windmill', 'storm', 'harrow']) keep(called(art), start - 3 * DAY);
/** An episode that never arrived. */
shelf.get(called('copper').n + 1)!.files.delete(episodeId(called('copper'), 2, 6));

shelf.get(called('storm').n + 1)!.stray = true;
shelf.get(called('copper').n + 1)!.set.tags = [1];

/** When Plex got the newest file of it. Nothing, when it has none. */
const newest = (k: Kept) => Math.max(0, ...[...k.files.values()].map((f) => f.at));
const inPlex = (kind?: 'movie' | 'tv') => [...shelf.values()].filter((k) => k.files.size && (!kind || k.t.kind === kind));

// ---- Downloads. They go on by themselves while somebody looks.

const SPEED = 38e6;
interface Download { id: number; k: Kept; parts: number[]; size: number; left: number; paused: boolean; trouble: '' | 'failed' | 'unknown'; nzo: string }
let downloads: Download[] = [];
let lastDownload = 0;
let stopped = false;
let ticked = start;
/** Nothing moves until a visitor has this copy, so everyone finds the same downloads halfway. */
let running = false;
export function begin() {
	running = true;
	ticked = Date.now();
}
function download(k: Kept, parts: number[], done = 0, trouble: Download['trouble'] = '', size = sizeOf(k.t, k.profile) * parts.length) {
	const id = (lastDownload += 20);
	downloads.push({ id, k, parts, size, left: Math.round(size * (1 - done)), paused: false, trouble, nzo: `SABnzbd_nzo_${id}` });
}
const kept = (art: string) => shelf.get(called(art).n + 1)!;
download(kept('deep'), [0], 0.64);
download(kept('harrow'), [1, 2, 3, 4].map((e) => episodeId(called('harrow'), 1, e)), 0.12);
download(kept('carto'), [0]);
download(kept('tin'), [0], 0, 'failed');
download(kept('copper'), [episodeId(called('copper'), 2, 6)], 1, 'unknown');

function arrive(d: Download) {
	downloads = downloads.filter((x) => x !== d);
	for (const p of d.parts) d.k.files.set(p, { ...fileFor(d.k, Date.now()), size: Math.round(d.size / d.parts.length) });
	for (const r of requests) if (r.t === d.k.t && r.status === 2) r.changed = Date.now();
}
function tick() {
	if (!running) return;
	let room = stopped ? 0 : ((Date.now() - ticked) / 1000) * SPEED;
	ticked = Date.now();
	for (const d of downloads.filter((d) => !d.trouble && !d.paused)) {
		const now = Math.min(room, d.left);
		d.left -= now;
		room -= now;
		if (d.left <= 0) arrive(d);
		if (room <= 0) break;
	}
	for (const s of searches.filter((s) => s.at < Date.now())) {
		searches = searches.filter((x) => x !== s);
		const wanted = s.parts.filter((p) => !s.k.files.has(p) && !downloads.some((d) => d.k === s.k && d.parts.includes(p)));
		if (wanted.length && shelf.get(s.k.t.n + 1) === s.k) download(s.k, wanted);
	}
}
/** What is being looked for turns up after a few seconds. */
let searches: { k: Kept; parts: number[]; at: number }[] = [];
const lookFor = (k: Kept, parts: number[]) => void searches.push({ k, parts, at: Date.now() + 4000 });
const wantedOf = (k: Kept, season?: number) => (k.t.kind === 'movie' ? (k.t.soon ? [] : [0]) : episodes(k.t).filter((e) => aired(e) && (season === undefined || e.season === season) && !k.off.has(e.id)).map((e) => e.id));

// ---- Requests.

interface Ask { id: number; t: Known; status: number; by: number; seasons: number[]; at: number; changed: number; profile: number | null }
let requests: Ask[] = [];
let lastAsk = 0;
function ask(t: Known, by: number, status: number, hoursAgo = 0, seasons: number[] = [], changed = hoursAgo): Ask {
	const r = { id: ++lastAsk, t, status, by, seasons, at: Date.now() - hoursAgo * HOUR, changed: Date.now() - changed * HOUR, profile: null };
	requests.push(r);
	return r;
}
ask(called('whale'), 2, 2, 80, [], 26);
ask(called('saltroad'), 3, 2, 75, [], 40);
ask(called('snail'), 4, 2, 170, [1], 120);
ask(called('deep'), 2, 2, 9);
ask(called('harrow'), 3, 2, 7, [1]);
ask(called('carto'), 1, 2, 6);
ask(called('storm'), 5, 2, 50);
ask(called('moon'), 4, 1, 3);
ask(called('cafe'), 2, 1, 98, [1, 2]);
ask(called('heist'), 5, 1, 1);

const may = new Map(PEOPLE.map((p, i) => [i + 1, p.may]));
const account = (id: number) => ({ id, email: PEOPLE[id - 1].email, plexId: PEOPLE[id - 1].plex, plexUsername: PEOPLE[id - 1].name.split(' ')[0].toLowerCase(), displayName: PEOPLE[id - 1].name, permissions: may.get(id)! });

/** Nobody may ask for these. */
let blocked: { t: Known; by: number; at: number }[] = [{ t: called('candle'), by: 1, at: start - 5 * DAY }];
function mediaOf(t: Known) {
	const blockedHere = blocked.some((b) => b.t === t);
	const k = shelf.get(t.n + 1);
	const open = requests.filter((r) => r.t === t && (r.status === 1 || r.status === 2));
	const seasons = t.seasons.flatMap((_, i) => {
		const all = episodes(t).filter((e) => e.season === i + 1 && aired(e));
		const have = all.filter((e) => k?.files.has(e.id)).length;
		const mine = open.filter((r) => r.seasons.includes(i + 1));
		const status = have && have === all.length ? 5 : have ? 4 : mine.some((r) => r.status === 2) ? 3 : mine.length ? 2 : 0;
		return status ? [{ seasonNumber: i + 1, status }] : [];
	});
	const here = t.kind === 'movie' ? k?.files.size : seasons.some((s) => s.status > 3);
	const status = here ? (t.kind === 'movie' || (seasons.length === t.seasons.length && seasons.every((s) => s.status === 5)) ? 5 : 4) : open.some((r) => r.status === 2) || (k?.monitored && wantedOf(k).length) ? 3 : open.length ? 2 : 0;
	return status || blockedHere ? {
		id: t.n + 1, tmdbId: t.tmdb, tvdbId: t.tvdb, mediaType: t.kind, status: blockedHere ? 6 : status, seasons,
		// Seerr knows the number in Sonarr or Radarr from when it sent the request there.
		...(open.some((r) => r.status === 2) ? { serviceId: 0, externalServiceId: t.n + 1 } : {}),
		downloadStatus: downloads.filter((d) => d.k.t === t).map((d) => ({ size: d.size, sizeLeft: d.left, status: d.trouble === 'failed' ? 'failed' : 'downloading', estimatedCompletionTime: iso(Date.now() + (upTo(d) / SPEED) * 1000) }))
	} : undefined;
}
const GENRE_IDS: Record<string, number> = { Action: 28, Adventure: 12, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99, Drama: 18, Family: 10751, Fantasy: 14, History: 36, Horror: 27, Music: 10402, Mystery: 9648, Romance: 10749, 'Sci-Fi': 878, Science: 878, Thriller: 53, War: 10752, Western: 37 };
const GENRES = [...new Set(TITLES.flatMap((t) => t.genres))].sort();
const genreId = (name: string) => GENRE_IDS[name] ?? 90_000 + GENRES.indexOf(name);
const result = (t: Known) => ({
	id: t.tmdb, mediaType: t.kind, overview: t.text, posterPath: `/${t.art}.jpg`, backdropPath: `/${t.art}-wide.jpg`, adult: false, genreIds: t.genres.map(genreId), originalLanguage: 'en', voteAverage: t.rating, voteCount: 200 + t.n * 31, popularity: 900 - 10 * ALL.filter((o) => o.kind === t.kind).indexOf(t), mediaInfo: mediaOf(t),
	...(t.kind === 'movie' ? { title: t.title, releaseDate: day(t.date) } : { name: t.title, firstAirDate: day(t.date) })
});
const asked = (r: Ask) => {
	const media = mediaOf(r.t) ?? { id: r.t.n + 1, tmdbId: r.t.tmdb, mediaType: r.t.kind, status: 1, seasons: [], downloadStatus: [] };
	return { id: r.id, status: r.status, type: r.t.kind, is4k: false, createdAt: iso(r.at), updatedAt: iso(r.changed), media, seasons: r.seasons.map((n) => ({ seasonNumber: n, status: r.status })), requestedBy: account(r.by), profileId: r.profile };
};
function approve(r: Ask) {
	r.status = 2;
	r.changed = Date.now();
	const k = shelf.get(r.t.n + 1) ?? keep(r.t, Date.now(), r.profile ?? 4);
	if (r.profile) k.profile = r.profile;
	lookFor(k, r.t.kind === 'movie' ? wantedOf(k) : r.seasons.flatMap((s) => wantedOf(k, s)));
}

// ---- Answers.

interface Asked { method: string; url: URL; path: string; q: URLSearchParams; headers: Headers; body: string }
type Service = (a: Asked) => Response | undefined;
const json = (value: unknown, status = 200) => Response.json(value, { status });
const empty = (status = 204) => new Response(null, { status });
const xml = (text: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?>${text}`, { headers: { 'content-type': 'application/xml' } });
const ART = new URL('art/', import.meta.url);
function picture(name: string): Response {
	const other = [...TROUPE.map((p) => p.photo), 'ruth-face'].includes(name) ? 'people/' : [...STUDIOS, ...NETWORKS].some((s) => s.logo === name) ? 'studios/' : '';
	if (other && name) return new Response(readFileSync(new URL(`${other}${name}.webp`, ART)), { headers: { 'content-type': 'image/webp' } });
	const known = /^([a-z]+)(-wide)?$/.exec(name);
	return known && ALL.some((t) => t.art === known[1]) ? new Response(readFileSync(new URL(`${name}.webp`, ART)), { headers: { 'content-type': 'image/webp' } }) : empty(404);
}
/** The name of a picture at the end of an address. */
const pictureAt = (path: string) => picture(path.split('/').at(-1)!.replace(/\.\w+$/, ''));
const parsed = (a: Asked): unknown => (a.body ? JSON.parse(a.body) : {});
const has = (text: string, q: string) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.toLowerCase().includes(w));

// ---- Plex.

const guids = (t: Known) => [{ id: `imdb://tt${t.tmdb}` }, { id: `tmdb://${t.tmdb}` }, ...(t.kind === 'tv' ? [{ id: `tvdb://${t.tvdb}` }] : [])];
const meta = (k: Kept) => {
	const { t } = k;
	const seasons = new Set(episodes(t).filter((e) => k.files.has(e.id)).map((e) => e.season));
	return {
		ratingKey: t.key, type: t.kind === 'movie' ? 'movie' : 'show', title: t.title, year: year(t), summary: t.text, thumb: `/library/metadata/${t.key}/thumb/${t.art}`, art: `/library/metadata/${t.key}/art/${t.art}-wide`,
		addedAt: seconds(t.kind === 'movie' ? newest(k) : k.added), duration: t.minutes * 60_000, ...(t.kind === 'tv' ? { childCount: seasons.size } : {}), Genre: t.genres.map((tag) => ({ tag })), studio: studioOf(t.n).name, Guid: guids(t)
	};
};
const section = (kind: 'movie' | 'tv') => (kind === 'movie' ? '1' : '2');
interface Stream { id: string; who: Person; k: Kept; part: number; from: number; paused?: boolean; player: object; session: object; media: object; converts?: object }
const audio = (codec: string, channels: number) => ({ id: '2', streamType: 2, codec, channels, selected: true });
let streams: Stream[] = [
	{
		id: 'one', who: PEOPLE[1], k: kept('longtide'), part: 0, from: start - 41 * 60_000, player: { title: 'Living room TV', product: 'Plex for LG', platform: 'webOS', state: 'playing', local: true, address: '192.168.1.50' }, session: { id: 'one', bandwidth: 24100, location: 'lan' },
		media: { id: '1', selected: true, videoResolution: '4k', Part: [{ selected: true, Stream: [{ id: '1', streamType: 1, codec: 'hevc', colorTrc: 'smpte2084' }, audio('eac3', 6)] }] }
	},
	{
		id: 'two', who: PEOPLE[2], k: kept('foxes'), part: episodeId(called('foxes'), 2, 3), from: start - 9 * 60_000, player: { title: 'Sam’s phone', product: 'Plex for iOS', platform: 'iOS', state: 'playing', local: false, address: '192.168.1.1', remotePublicAddress: '203.0.113.9' }, session: { id: 'two', bandwidth: 10_000, location: 'wan' },
		media: { id: '1', videoResolution: '1080', Part: [{ Stream: [{ id: '1', streamType: 1, codec: 'h264' }, audio('aac', 2)] }] },
		converts: { videoDecision: 'transcode', audioDecision: 'transcode', throttled: false, complete: false, speed: 3.4, sourceVideoCodec: 'hevc', sourceAudioCodec: 'truehd', videoCodec: 'h264', audioCodec: 'aac', audioChannels: 2, transcodeHwEncoding: 'qsv' }
	},
	{
		id: 'three', who: PEOPLE[3], k: kept('bakery'), part: 0, from: start - 40 * 60_000, player: { title: 'Nina’s tablet', product: 'Plex for Android', platform: 'Android', state: 'playing', local: false, address: '192.168.1.1', remotePublicAddress: '203.0.113.24' }, session: { id: 'three', bandwidth: 20_000, location: 'wan' },
		media: { id: '1', selected: true, videoResolution: '1080', Part: [{ selected: true, Stream: [{ id: '1', streamType: 1, codec: 'h264' }, audio('ac3', 6)] }] }
	}
];
const sessionOf = (s: Stream) => {
	const { t } = s.k;
	const length = t.minutes * 60_000;
	const e = episodes(t).find((e) => e.id === s.part);
	return {
		sessionKey: s.id, ratingKey: e ? `9${e.id}` : t.key, duration: length, viewOffset: ((s.paused ? start : Date.now()) - s.from) % length, User: { id: String(s.who.plex), title: s.who.name.split(' ')[0] }, Player: s.player, Session: s.session, Media: [s.media],
		...(e ? { type: 'episode', title: e.title, grandparentTitle: t.title, grandparentRatingKey: t.key, parentIndex: e.season, index: e.number } : { type: 'movie', title: t.title }), ...(s.converts ? { TranscodeSession: s.converts } : {})
	};
};

/** When each command of Radarr and Sonarr has ended. */
const commands: number[] = [];

const plex: Service = ({ path, q }) => {
	const box = (value: object) => json({ MediaContainer: value });
	if (path === '/identity') return box({ machineIdentifier: 'demo' });
	if (path === '/myplex/account') return json({ MyPlex: { mappingState: 'mapped', mappingError: '', signInState: 'ok' } });
	if (path === '/:/prefs') return box({ Setting: [{ id: 'PublishServerOnPlexOnlineKey', value: true }, { id: 'WanTotalMaxUploadRate', value: 100_000 }] });
	if (path === '/library/sections') return box({ Directory: [{ key: '1', type: 'movie', title: 'Movies' }, { key: '2', type: 'show', title: 'Shows' }] });
	if (path === '/status/sessions') return box({ size: streams.length, Metadata: streams.map(sessionOf) });
	if (path === '/status/sessions/terminate') return (streams = streams.filter((s) => s.id !== q.get('sessionId'))), empty(200);
	if (path === '/photo/:/transcode') return pictureAt(q.get('url') ?? '');
	const list = path.match(/^\/library\/sections\/([12])\/all$/);
	if (list) {
		const some = inPlex(list[1] === '1' ? 'movie' : 'tv');
		const since = Number(q.get('addedAt>>') ?? 0);
		const all = q.get('type') !== '4' ? some.map(meta) : some.flatMap((k) => [...k.files].map(([id, f]) => ({ ratingKey: `9${id}`, type: 'episode', title: '', grandparentRatingKey: k.t.key, parentIndex: Math.floor((id % 10_000) / 100), index: id % 100, addedAt: seconds(f.at) }))).filter((e) => e.addedAt > since).sort((a, b) => b.addedAt - a.addedAt);
		const from = Number(q.get('X-Plex-Container-Start') ?? 0);
		return box({ totalSize: all.length, Metadata: all.slice(from, from + Number(q.get('X-Plex-Container-Size') ?? all.length)) });
	}
	const [, key, more] = path.match(/^\/library\/metadata\/(\d+)(\/children|\/allLeaves)?$/) ?? [];
	// What a stream looked like before it was converted.
	if (key?.startsWith('9') && !more) return box({ Metadata: [{ Media: [{ id: 1, videoResolution: '1080', Part: [{ Stream: [{ id: 1, streamType: 1, codec: 'hevc' }, { id: 2, streamType: 2, codec: 'truehd', channels: 8 }] }] }] }] });
	const k = inPlex().find((k) => k.t.key === key);
	if (!k) return;
	const there = episodes(k.t).filter((e) => k.files.has(e.id));
	if (more === '/allLeaves') return box({ Metadata: there.map((e) => ({ ratingKey: `9${e.id}`, type: 'episode', title: e.title, parentIndex: e.season, index: e.number })) });
	if (more) return box({ Metadata: k.t.seasons.flatMap((_, i) => { const n = there.filter((e) => e.season === i + 1).length; return n ? [{ ratingKey: `${k.t.key}${i + 1}`, type: 'season', title: `Season ${i + 1}`, index: i + 1, leafCount: n }] : []; }) });
	return box({ Metadata: [{ ...meta(k), Role: castOf(k.t.n).map((c) => ({ tag: c.name, role: c.role })) }] });
};

const plexAccount = (p: Person) => ({ id: p.plex, uuid: `demo${p.plex}`, username: p.name.split(' ')[0].toLowerCase(), title: p.name, friendlyName: p.name, email: p.email, confirmed: true });
const plexTv: Service = ({ path, headers }) => {
	const token = headers.get('x-plex-token') ?? '';
	if (path === '/api/v2/pins') return json({ id: 1, code: 'demo' }, 201);
	if (path === '/api/v2/pins/1') return json({ id: 1, authToken: `demo-${atDoor.plex}` });
	if (path === '/api/v2/user') return json(plexAccount(PEOPLE.find((p) => token === `demo-${p.plex}`) ?? PEOPLE[0]));
	if (path === '/api/v2/resources') return json([{ name: 'House', provides: 'server', owned: true, clientIdentifier: 'demo', connections: [{ protocol: 'https', address: '192.168.1.10', port: 32400, uri: 'https://192-168-1-10.demo.plex.direct:32400', local: true, relay: false }, { protocol: 'https', address: '192.0.2.10', port: 32400, uri: `https://plex.${DOMAIN}:32400`, local: false, relay: false }] }]);
	if (path === '/api/v2/geoip') return xml('<location code="US" country="United States" city="Springfield" subdivisions="Anywhere"/>');
	if (path === '/api/servers/demo') return xml('<MediaContainer><Server name="House"><Section id="1" key="1" title="Movies" type="movie"/><Section id="2" key="2" title="Shows" type="show"/></Server></MediaContainer>');
	if (path === '/api/servers/demo/shared_servers')
		return xml(`<MediaContainer machineIdentifier="demo">${PEOPLE.slice(1).map((p, i) => `<SharedServer id="${i + 1}" username="${plexAccount(p).username}" email="${p.email}" userID="${p.plex}"><Section key="1" title="Movies" type="movie" shared="1"/><Section key="2" title="Shows" type="show" shared="1"/></SharedServer>`).join('')}</MediaContainer>`);
};

// ---- Sonarr and Radarr.

const arrTitle = (k: Kept) => {
	const { t } = k;
	const base = {
		id: t.n + 1, title: t.title, sortTitle: t.title.toLowerCase().replace(/^(the|a) /, ''), year: year(t), tmdbId: t.tmdb, ...(t.kind === 'tv' ? { tvdbId: t.tvdb } : {}), monitored: k.monitored, qualityProfileId: k.profile, genres: t.genres, added: iso(k.added), overview: t.text,
		images: [{ coverType: 'poster', url: `/MediaCover/${t.n + 1}/poster.jpg?lastWrite=1`, remoteUrl: `https://image.tmdb.org/t/p/original/${t.art}.jpg` }], path: `${k.root}/${t.title} (${year(t)})`, ...k.set
	};
	const file = k.files.get(0);
	if (t.kind === 'movie') return { ...base, hasFile: file !== undefined, isAvailable: !t.soon, sizeOnDisk: file?.size ?? 0, ...(file ? { movieFile: copyOf(t, 0, file) } : {}) };
	const count = (list: Episode[]) => {
		const have = list.filter((e) => k.files.has(e.id));
		return { episodeFileCount: have.length, episodeCount: list.filter((e) => k.files.has(e.id) || (aired(e) && !k.off.has(e.id))).length, totalEpisodeCount: list.length, sizeOnDisk: have.reduce((n, e) => n + k.files.get(e.id)!.size, 0) };
	};
	return { ...base, status: statusOf(t) === 'Returning Series' ? 'continuing' : 'ended', network: studioOf(t.n).name, statistics: count(episodes(t)), seasons: t.seasons.map((_, i) => { const all = episodes(t).filter((e) => e.season === i + 1); return { seasonNumber: i + 1, monitored: all.some((e) => !k.off.has(e.id)), statistics: count(all) }; }) };
};
const copyOf = (t: Known, part: number, f: Copy) => ({
	id: f.id, size: f.size, relativePath: `${fileName(t, part, f.quality)}.mkv`, languages: f.languages ?? [LANGUAGES[0]], mediaInfo: { audioCodec: 'EAC3', audioChannels: 5.1, videoCodec: 'x265' },
	quality: { quality: { id: QUALITIES.find((q) => q.name === f.quality)?.id ?? 3, name: f.quality }, revision: { version: 1, real: 0, isRepack: false } }
});
const partOf = (t: Known, id: number) => {
	const e = episodes(t).find((e) => e.id === id);
	return e && { id, seriesId: t.n + 1, seasonNumber: e.season, episodeNumber: e.number, title: e.title };
};
const fileName = (t: Known, part: number, quality: string) => {
	const e = episodes(t).find((e) => e.id === part);
	return `${t.title.replace(/[^\w ]/g, '').replace(/ +/g, '.')}.${e ? `S${String(e.season).padStart(2, '0')}E${String(e.number).padStart(2, '0')}` : year(t)}.${quality.replace(/^(\w+)-(\d+p)$/, '$2.$1')}`;
};
const queued = (d: Download) => d.parts.map((p, i) => ({
	id: d.id + i, downloadId: d.nzo, title: d.trouble === 'unknown' ? fileName(d.k.t, p, 'WEB-1080p').replace('.S', '.and.the.Painted.River.S') : fileName(d.k.t, p, 'WEB-1080p'), size: d.size, sizeleft: d.trouble === 'unknown' ? 0 : d.left, timeleft: clock(upTo(d)),
	...(d.k.t.kind === 'movie' ? { movieId: d.k.t.n + 1, movie: arrTitle(d.k) } : { seriesId: d.k.t.n + 1, series: arrTitle(d.k), episode: partOf(d.k.t, p) }),
	...(d.trouble === 'failed' ? { status: 'failed', trackedDownloadStatus: 'warning', trackedDownloadState: 'failedPending', errorMessage: 'Unpacking failed, archive is damaged' }
		: d.trouble === 'unknown' ? { status: 'completed', trackedDownloadStatus: 'warning', trackedDownloadState: 'importBlocked', statusMessages: [{ title: fileName(d.k.t, p, 'WEB-1080p').replace('.S', '.and.the.Painted.River.S'), messages: ['Found matching series via grab history, but release was matched to series by ID. Automatic import is not possible. See the FAQ for details.'] }] }
		: { status: d.paused ? 'paused' : 'downloading', trackedDownloadStatus: 'ok', trackedDownloadState: 'downloading' })
}));
/** What has to come in before this one is there. */
const upTo = (d: Download) => downloads.slice(0, downloads.indexOf(d) + 1).filter((x) => !x.trouble).reduce((n, x) => n + x.left, 0);
const clock = (bytes: number) => {
	const s = Math.ceil(bytes / SPEED);
	return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const RELEASES: [quality: string, size: number, hours: number, seeders: number | null, against: string][] = [
	['Bluray-1080p', 1, 900, null, ''], ['WEBDL-1080p', 0.7, 340, 48, ''], ['WEBDL-1080p', 0.66, 2100, null, ''], ['Bluray-2160p', 3.4, 880, null, 'Bluray-2160p is not wanted in profile'], ['HDTV-720p', 0.3, 5200, 3, 'HDTV-720p is not wanted in profile']
];
let found: { k: Kept; parts: number[] } | null = null;

const arr = (kind: 'movie' | 'tv'): Service => (a) => {
	const { method, q } = a;
	const movie = kind === 'movie';
	if (a.path === '/ping') return json({ status: 'OK' });
	const path = a.path.replace('/api/v3', '').toLowerCase();
	const mine = () => [...shelf.values()].filter((k) => k.t.kind === kind);
	const get = (id: unknown) => mine().find((k) => k.t.n + 1 === Number(id));
	const own = movie ? 'movie' : 'series';
	const ids = (movie ? 'movieIds' : 'seriesIds') as string;
	const waiting = downloads.filter((d) => d.k.t.kind === kind);

	if (path === '/system/status') return json({ appName: movie ? 'Radarr' : 'Sonarr', version: movie ? '6.0.4' : '4.0.16' });
	if (path === '/downloadclient') return json([{ implementation: 'Sabnzbd', enable: true, fields: [{ name: 'host', value: '192.168.1.10' }, { name: 'port', value: 8080 }] }]);
	if (path === '/qualityprofile') return json(PROFILES);
	if (path === '/rootfolder') return json([{ path: movie ? '/data/movies' : '/data/tv', freeSpace: 640 * GB }, { path: movie ? '/data/kids/movies' : '/data/kids/tv', freeSpace: 210 * GB }]);
	if (path === '/language') return json(LANGUAGES);
	if (path === '/qualitydefinition') return json(QUALITIES.map((quality) => ({ quality })));
	if (path === '/tag' && method === 'GET') return json(tags);
	if (path === '/tag') {
		const made = { id: tags.length + 1, label: String((parsed(a) as { label: string }).label).slice(0, 40) };
		// Each visitor has a copy of their own, and nobody needs more than this.
		if (tags.length < 50) tags.push(made);
		return json(made, 201);
	}
	if (path === '/diskspace') return json([{ path: '/data', freeSpace: 640 * GB, totalSpace: 1500 * GB }]);
	if (path === '/calendar') {
		const [from, to] = [Date.parse(q.get('start')!), Date.parse(q.get('end')!)];
		if (movie) return json(ALL.filter((t) => t.kind === 'movie' && t.soon && t.date > from && t.date < to).map((t) => ({ title: t.title, tmdbId: t.tmdb, overview: t.text, digitalRelease: `${day(t.date)}T00:00:00Z`, images: [{ coverType: 'poster', remoteUrl: `https://image.tmdb.org/t/p/original/${t.art}.jpg` }, { coverType: 'fanart', remoteUrl: `https://image.tmdb.org/t/p/original/${t.art}-wide.jpg` }] })));
		return json(mine().flatMap((k) => episodes(k.t).filter((e) => e.at >= from && e.at < to).map((e) => ({
			title: e.title, seasonNumber: e.season, episodeNumber: e.number, airDateUtc: iso(e.at), overview: k.t.text, series: arrTitle(k), ...(e.number === k.t.seasons[e.season - 1] ? { finaleType: 'season' } : {})
		}))));
	}
	if (path === '/queue') return json({ totalRecords: waiting.length, records: waiting.flatMap(queued) });
	const row = path.match(/^\/queue\/(\d+)$/);
	if (row && method === 'DELETE') return (downloads = downloads.filter((d) => !d.parts.some((_, i) => d.id + i === Number(row[1])))), json({});
	const cover = path.match(/^\/mediacover\/(\d+)\/poster-(?:250|500)\.jpg$/);
	if (cover) return picture(get(cover[1])?.t.art ?? '');

	if (path === `/${own}/lookup`) {
		const term = q.get('term') ?? '';
		const id = Number(term.match(/^(?:tmdb|tvdb):(\d+)$/)?.[1] ?? 0);
		return json(ALL.filter((t) => t.kind === kind && (id ? (movie ? t.tmdb : t.tvdb) === id : has(t.title, term))).map((t) => arrTitle(shelf.get(t.n + 1) ?? { t, monitored: false, profile: 4, added: 0, files: new Map(), off: new Set(), renamed: true, ...fresh(t) })).map((t) => ({ ...t, id: get(t.id) ? t.id : 0 })));
	}
	if (path === `/${own}` && method === 'POST') {
		const sent = parsed(a) as { tmdbId: number; tvdbId?: number; qualityProfileId: number; monitored: boolean; seasons?: { seasonNumber: number; monitored: boolean }[]; addOptions?: { searchForMovie?: boolean; searchForMissingEpisodes?: boolean; monitor?: string } };
		const t = ALL.find((t) => t.kind === kind && (movie ? t.tmdb === sent.tmdbId : t.tvdb === sent.tvdbId));
		if (!t) return json({ message: 'Not found' }, 400);
		const k = keep(t, Date.now(), sent.qualityProfileId);
		k.monitored = sent.monitored;
		const want = sent.addOptions?.monitor ?? 'all';
		for (const e of episodes(t)) if (want === 'none' || (want === 'skip' && !sent.seasons?.find((s) => s.seasonNumber === e.season)?.monitored) || (want === 'future' && aired(e)) || (want === 'firstSeason' && e.season !== 1) || (want === 'lastSeason' && e.season !== t.seasons.length)) k.off.add(e.id);
		if (sent.addOptions?.searchForMovie || sent.addOptions?.searchForMissingEpisodes) lookFor(k, wantedOf(k));
		return json(arrTitle(k), 201);
	}
	if (path === `/${own}`) return json(mine().filter((k) => (!q.get('tmdbId') || k.t.tmdb === Number(q.get('tmdbId'))) && (!q.get('tvdbId') || k.t.tvdb === Number(q.get('tvdbId')))).map(arrTitle));
	const gone = (k: Kept) => {
		shelf.delete(k.t.n + 1);
		downloads = downloads.filter((d) => d.k !== k);
		for (const r of requests) if (r.t === k.t && r.status === 2) requests = requests.filter((x) => x !== r);
	};
	if (path === `/${own}/editor`) {
		const sent = parsed(a) as Record<string, unknown>;
		for (const id of sent[ids] as number[]) {
			const k = get(id);
			if (!k) continue;
			if (method === 'DELETE') gone(k);
			else {
				if (typeof sent.monitored === 'boolean') k.monitored = sent.monitored;
				if (sent.qualityProfileId) k.profile = Number(sent.qualityProfileId);
				if (sent.rootFolderPath) k.root = String(sent.rootFolderPath);
				for (const f of SETS) if (sent[f] !== undefined && f !== 'tags') k.set[f] = sent[f];
				if (Array.isArray(sent.tags)) {
					const [has, now] = [(k.set.tags ?? []) as number[], sent.tags as number[]];
					k.set.tags = sent.applyTags === 'add' ? [...new Set([...has, ...now])] : sent.applyTags === 'remove' ? has.filter((t) => !now.includes(t)) : now;
				}
			}
		}
		return json([], 202);
	}
	if (path === '/seasonpass') {
		const sent = parsed(a) as { series: { id: number; monitored: boolean }[]; monitoringOptions: { monitor: string } };
		const how = sent.monitoringOptions.monitor;
		for (const s of sent.series) {
			const k = get(s.id);
			if (!k) continue;
			k.monitored = s.monitored;
			k.off = new Set(episodes(k.t).filter((e) => how === 'none' || (how === 'future' && aired(e)) || (how === 'missing' && k.files.has(e.id)) || (how === 'lastSeason' && e.season !== k.t.seasons.length)).map((e) => e.id));
		}
		return json([], 202);
	}
	const one = path.match(/^\/(?:movie|series)\/(\d+)$/);
	if (one) {
		const k = get(one[1]);
		if (!k) return json({ message: 'NotFound' }, 404);
		if (method === 'DELETE') return gone(k), json({});
		if (method === 'PUT') {
			const sent = parsed(a) as { monitored: boolean; seasons?: { seasonNumber: number; monitored: boolean }[] };
			k.monitored = sent.monitored;
			for (const s of sent.seasons ?? []) {
				const all = episodes(k.t).filter((e) => e.season === s.seasonNumber);
				if (s.monitored !== all.some((e) => !k.off.has(e.id))) for (const e of all) k.off[s.monitored ? 'delete' : 'add'](e.id);
			}
		}
		return json(arrTitle(k));
	}

	const files = (list: number[]) => { for (const k of mine()) for (const [part, f] of k.files) if (list.includes(f.id)) k.files.delete(part); };
	const single = path.match(/^\/(?:moviefile|episodefile)\/(\d+)$/);
	if (path === '/moviefile/editor' || path === '/episodefile/editor') {
		const sent = parsed(a) as { movieFileIds?: number[]; episodeFileIds?: number[]; quality: { quality: Named }; languages: Named[] };
		for (const k of mine()) for (const f of k.files.values()) if ((sent.movieFileIds ?? sent.episodeFileIds ?? []).includes(f.id)) Object.assign(f, { quality: sent.quality.quality.name, languages: sent.languages });
		return json([], 202);
	}
	if (single) return files([Number(single[1])]), json({});
	if (path === '/episodefile/bulk') return files((parsed(a) as { episodeFileIds: number[] }).episodeFileIds), json({});
	const k = get(q.get('movieId') ?? q.get('seriesId') ?? 0);
	if (path === '/episodefile') return json(k ? [...k.files].map(([part, f]) => ({ ...copyOf(k.t, part, f), seasonNumber: partOf(k.t, part)?.seasonNumber })) : []);
	if (path === '/episode')
		return json(k ? episodes(k.t).filter((e) => !q.get('seasonNumber') || e.season === Number(q.get('seasonNumber'))).map((e) => {
			const f = k.files.get(e.id);
			return { ...partOf(k.t, e.id), monitored: !k.off.has(e.id), hasFile: f !== undefined, episodeFileId: f?.id ?? 0, airDateUtc: iso(e.at), ...(f ? { episodeFile: copyOf(k.t, e.id, f) } : {}) };
		}) : []);
	if (path === '/episode/monitor') {
		const { episodeIds, monitored } = parsed(a) as { episodeIds: number[]; monitored: boolean };
		for (const k of mine()) for (const e of episodes(k.t)) if (episodeIds.includes(e.id)) k.off[monitored ? 'delete' : 'add'](e.id);
		return json([], 202);
	}
	if (path === `/history/${own}`)
		return json(k ? [...k.files].filter(([part]) => !q.get('seasonNumber') || partOf(k.t, part)?.seasonNumber === Number(q.get('seasonNumber'))).flatMap(([part, f], i) => {
			const same = { downloadId: f.from, sourceTitle: fileName(k.t, part, f.quality), quality: { quality: { name: f.quality } }, ...(movie ? {} : { episodeId: part, episode: partOf(k.t, part) }) };
			return [{ id: i * 2 + 1, eventType: 'grabbed', date: iso(f.at - HOUR / 2), ...same }, { id: i * 2 + 2, eventType: 'downloadFolderImported', date: iso(f.at), data: { fileId: String(f.id) }, ...same }];
		}) : []);
	if (path.startsWith('/history/failed/')) return json({});
	if (path === '/rename') return json(k && !k.renamed ? [...k.files].filter(([part]) => !q.get('seasonNumber') || partOf(k.t, part)?.seasonNumber === Number(q.get('seasonNumber'))).slice(0, 6).map(([part, f]) => ({ episodeFileId: f.id, existingPath: `${fileName(k.t, part, f.quality).toLowerCase()}.mkv`, newPath: `${k.t.title}${part ? ` - S${partOf(k.t, part)!.seasonNumber}E${partOf(k.t, part)!.episodeNumber}` : ` (${year(k.t)})`} ${f.quality}.mkv` })) : []);

	if (path === '/release' && method === 'GET') {
		const e = mine().find((k) => q.get('episodeId') && episodes(k.t).some((e) => e.id === Number(q.get('episodeId'))));
		const target = e ?? k;
		if (!target) return json([]);
		found = { k: target, parts: e ? [Number(q.get('episodeId'))] : movie ? [0] : episodes(target.t).filter((e) => e.season === Number(q.get('seasonNumber')) && aired(e)).map((e) => e.id) };
		const usual = sizeOf(target.t, 4) * found.parts.length;
		return json(RELEASES.map(([name, size, ageHours, seeders, against], i) => ({
			guid: `demo-${i}`, indexerId: 1, indexer: seeders === null ? 'Harbour Index' : 'Tide Tracker', title: `${fileName(target.t, found!.parts[0], name)}-GRP`, size: Math.round(usual * size), quality: { quality: { name, resolution: Number(name.match(/(\d+)p/)![1]) } }, ageHours,
			protocol: seeders === null ? 'usenet' : 'torrent', ...(seeders === null ? {} : { seeders }), languages: [{ name: 'English' }], rejected: against !== '', rejections: against ? [against] : [], downloadAllowed: true
		})));
	}
	if (path === '/release') {
		const r = RELEASES[Number((parsed(a) as { guid: string }).guid.slice(5))];
		if (found && r) download(found.k, found.parts, 0, '', Math.round(sizeOf(found.k.t, 4) * found.parts.length * r[1]));
		return json({});
	}
	if (path === '/manualimport' && q.get('folder')) {
		const k = mine().find((k) => k.stray && !k.files.size && (arrTitle(k) as { path: string }).path === q.get('folder'));
		const name = k && `${fileName(k.t, 0, 'WEBDL-1080p')}.mkv`;
		return json(k ? [{ path: `${q.get('folder')}/${name}`, relativePath: name, size: sizeOf(k.t, 4), quality: { quality: QUALITIES[3] }, languages: [LANGUAGES[0]] }] : []);
	}
	if (path === '/manualimport') {
		const d = downloads.find((d) => d.nzo === q.get('downloadId'));
		return json(d ? d.parts.map((_, i) => ({ path: `/downloads/copper-${i + 1}.mkv`, relativePath: `copper-${i + 1}.mkv`, folderName: 'copper', size: Math.round(d.size / d.parts.length), quality: { quality: { id: 3 } }, languages: [{ id: 1 }] })) : []);
	}
	if (path === '/command') {
		const c = parsed(a) as { name: string; movieIds?: number[]; seriesIds?: number[]; seriesId?: number; seasonNumber?: number; episodeIds?: number[]; files?: number[] | { downloadId: string; movieId?: number; seriesId?: number; episodeIds?: number[] }[] };
		if (c.name === 'MoviesSearch') for (const id of c.movieIds ?? []) { const k = get(id); if (k) lookFor(k, wantedOf(k)); }
		if (c.name === 'SeriesSearch' || c.name === 'SeasonSearch') { const k = get(c.seriesId); if (k) lookFor(k, wantedOf(k, c.seasonNumber)); }
		if (c.name === 'MissingEpisodeSearch') { const k = get(c.seriesId); if (k) lookFor(k, wantedOf(k).filter((id) => !k.files.has(id))); }
		if (c.name === 'EpisodeSearch') for (const k of mine()) { const some = episodes(k.t).filter((e) => c.episodeIds?.includes(e.id)).map((e) => e.id); if (some.length) lookFor(k, some); }
		if (/^Rename/.test(c.name)) for (const id of c.movieIds ?? c.seriesIds ?? []) { const k = get(id); if (k) k.renamed = true; }
		if (c.name === 'RenameFiles') { const k = get(c.seriesId); if (k) k.renamed = true; }
		for (const f of c.files ?? []) {
			if (typeof f === 'number') continue;
			const [d, k] = [downloads.find((d) => d.nzo === f.downloadId), get(f.movieId ?? f.seriesId)];
			if (!d && k?.stray) k.files.set(0, fileFor(k, Date.now()));
			if (d && k) arrive(Object.assign(d, { k, parts: f.episodeIds ?? [0] }));
		}
		// Each one takes a few seconds, so there is something to see in Activity.
		commands.push(Date.now() + 4000);
		return json({ id: commands.length }, 201);
	}
	const command = Number(path.match(/^\/command\/(\d+)$/)?.[1]);
	if (command) return method === 'DELETE' ? json({}, 409) : json({ id: command, status: (commands[command - 1] ?? 0) > Date.now() ? 'started' : 'completed' });
};

// ---- SABnzbd.

const sabnzbd: Service = ({ q }) => {
	const [mode, name, value] = [q.get('mode'), q.get('name'), q.get('value')];
	if (mode === 'version') return json({ version: '4.5.5' });
	const list = downloads.filter((d) => !d.trouble);
	const hit = list.find((d) => d.nzo === value);
	if (mode === 'pause' || mode === 'resume') return (stopped = mode === 'pause'), json({ status: true });
	if (mode === 'queue' && !name) {
		let before = 0;
		return json({ queue: { version: '4.5.5', paused: stopped, kbpersec: String(list.some((d) => !d.paused) ? SPEED / 1024 : 0), slots: list.map((d, i) => ({ nzo_id: d.nzo, filename: fileName(d.k.t, d.parts[0], 'WEB-1080p'), status: d.paused ? 'Paused' : i ? 'Queued' : 'Downloading', mb: String(d.size / 1048576), mbleft: String(d.left / 1048576), percentage: String(Math.trunc((1 - d.left / d.size) * 100)), timeleft: clock((before += d.left)) })) } });
	}
	if (!hit) return json({ status: false });
	if (mode === 'switch') {
		downloads = downloads.filter((d) => d !== hit);
		downloads.splice(downloads.findIndex((d) => d.nzo === q.get('value2')), 0, hit);
		return json({ result: { position: 0, priority: 0 } });
	}
	if (name === 'delete') downloads = downloads.filter((d) => d !== hit);
	else hit.paused = name === 'pause';
	return json({ status: true });
};

// ---- Seerr.

const trending = ['moon', 'cafe', 'deep', 'nightbus', 'octopus', 'harbour', 'glass', 'whale', 'campfire', 'heist', 'parcel', 'submarine', 'honey', 'kitchen', 'candle', 'pizza', 'maze', 'cat', 'longtide', 'book'].map(called);
const genresIn = (kind: string) => GENRES.filter((g) => ALL.some((t) => t.kind === kind && t.genres.includes(g))).map((name) => ({ id: genreId(name), name }));
const STREAMERS = ['Lanternfish Plus', 'Kite', 'Harbour TV Go', 'Nightjar Now', 'Tin Roof Play', 'Puffin', 'Moonbeam', 'Cinema Club', 'Bright Box', 'Channel North', 'Oak & Ivy', 'Sofa', 'Teapot TV', 'Matinee', 'Night Owl', 'Family Room', 'Snowglobe', 'Paper Lantern'];
const SERIES = ['robotone', 'robot', 'robottwo', 'robotthree'];
const WORDS = ['lighthouse', 'heist', 'road trip', 'small town', 'detective', 'space travel', 'friendship', 'based on true story'];
/** What a list on Seerr shows with these filters. */
function browse(q: URLSearchParams, kind: string): Known[] {
	const has = (name: string, some: (string | number)[]) => !q.get(name) || q.get(name)!.split(/[|,]/).some((v) => some.map(String).includes(v));
	const least = (names: string[], value: string | number) => names.every((n) => !q.get(n) || (typeof value === 'number' ? value >= Number(q.get(n)) : value >= q.get(n)!));
	const most = (names: string[], value: string | number) => names.every((n) => !q.get(n) || (typeof value === 'number' ? value <= Number(q.get(n)) : value <= q.get(n)!));
	const every = (name: string, some: number[]) => !q.get(name)?.includes(',') || q.get(name)!.split(',').every((v) => some.includes(Number(v)));
	const state = (t: Known) => ({ 'Returning Series': '0', Ended: '3', Canceled: '4' })[statusOf(t)]!;
	const some = ALL.filter((t) => t.kind === kind && has('genre', t.genres.map(genreId)) && every('genre', t.genres.map(genreId)) && has('status', [state(t)]) && has('watchProviders', [t.n % STREAMERS.length, (t.n * 7) % STREAMERS.length].map((i) => i + 1)) && has('certification', [['G', 'PG', 'PG-13', 'R'][t.n % 4]]) && has('status', [{ 'Returning Series': 0, Ended: 3, Canceled: 4 }[statusOf(t)]])
		&& has(kind === 'tv' ? 'network' : 'studio', [studioOf(t.n).id]) && has('keywords', [(t.n % WORDS.length) + 1]) && !(q.get('excludeKeywords') && has('excludeKeywords', [(t.n % WORDS.length) + 1])) && ['', 'all', 'en'].some((l) => (q.get('language') ?? '').split('|').includes(l))
		&& least(['primaryReleaseDateGte', 'firstAirDateGte'], day(t.date)) && most(['primaryReleaseDateLte', 'firstAirDateLte'], day(t.date)) && least(['withRuntimeGte'], t.minutes) && most(['withRuntimeLte'], t.minutes)
		&& least(['voteAverageGte'], t.rating) && most(['voteAverageLte'], t.rating) && least(['voteCountGte'], 200 + t.n * 31) && most(['voteCountLte'], 200 + t.n * 31));
	const [by, way] = (q.get('sortBy') ?? '').split('.');
	const order = by.includes('date') ? (a: Known, b: Known) => a.date - b.date : by.includes('vote') ? (a: Known, b: Known) => a.rating - b.rating : by.includes('original') ? (a: Known, b: Known) => a.title.localeCompare(b.title) : null;
	return order ? some.toSorted((a, b) => order(a, b) * (way === 'asc' ? 1 : -1)) : some;
}
const statusOf = (t: Known) => (AIRING[t.art] || t.soon || t.seasons.length < 2 || t.n % 3 === 0 ? 'Returning Series' : t.n % 3 === 1 ? 'Ended' : 'Canceled');
const alike = (t: Known) => ALL.filter((o) => o !== t).map((o) => ({ o, score: o.genres.filter((g) => t.genres.includes(g)).length * 10 + o.rating })).filter((x) => x.score > 10).sort((a, b) => b.score - a.score).slice(0, 40).map((x) => x.o);
/** Only one of them has a photo that is more than a face. */
const photoOf = (p: { photo: string }, small = false) => (p.photo ? `/${p.photo}${small && p.photo === 'ruth' ? '-face' : ''}.jpg` : null);
const company = (s: (typeof STUDIOS | typeof NETWORKS)[number]) => ({ id: s.id, name: s.name, headquarters: s.place, logoPath: `/${s.logo}.png` });
const seerr: Service = (a) => {
	const { method, q, headers } = a;
	const path = a.path.replace('/api/v1', '');
	const me = Number(headers.get('x-api-user') ?? 1);
	const list = (some: Known[], all = some) => json({ page: 1, totalResults: all.length, results: some.map(result) });
	if (path === '/status') return json({ version: '3.0.1', commitTag: 'local' });
	if (path === '/auth/me') return json(account(me));
	if (path === '/user') return json({ results: PEOPLE.map((_, i) => account(i + 1)) });
	if (path === '/search') return json({ page: 1, results: [
		...TROUPE.filter((p) => has(p.name, q.get('query') ?? '')).map((p) => ({ id: p.id, mediaType: 'person', name: p.name, adult: false, profilePath: photoOf(p, true), knownFor: ALL.filter((t) => [...castOf(t.n), ...crewOf(t.n)].some((c) => c.id === p.id)).slice(0, 3).map(result) })),
		...ALL.filter((t) => has(t.title, q.get('query') ?? '')).slice(0, 20).map(result)
	] });
	if (path === '/search/company') return json({ page: 1, results: STUDIOS.filter((s) => has(s.name, q.get('query') ?? '')).map((s) => ({ id: s.id, name: s.name, logo_path: `/${s.logo}.png`, origin_country: '' })) });
	const page = (some: Known[]) => { const from = (Number(q.get('page') ?? 1) - 1) * 20; return list(some.slice(from, from + 20), some); };
	if (path === '/discover/trending') return page([...trending, ...ALL.filter((t) => !trending.includes(t))]);
	if (/^\/discover\/(movies|tv)(\/language\/en)?$/.test(path)) return page(browse(q, path.startsWith('/discover/tv') ? 'tv' : 'movie'));
	if (/^\/genres\/(movie|tv)$/.test(path)) return json(genresIn(path.endsWith('tv') ? 'tv' : 'movie'));
	const slider = path.match(/^\/discover\/genreslider\/(movie|tv)$/)?.[1];
	if (slider) return json(genresIn(slider).map((g) => ({ ...g, backdrops: ALL.filter((t) => t.kind === slider && t.genres.includes(g.name)).map((t) => `/${t.art}-wide.jpg`) })));
	if (path === '/collection/1') return json({ id: 1, name: 'Rusty & June Collection', overview: 'A retired robot and the girl who found it, across four adventures.', backdropPath: '/robot-wide.jpg', parts: SERIES.map((art) => result(called(art))) });
	if (path === '/settings/public') return json({ streamingRegion: 'CA', discoverRegion: '', originalLanguage: '' });
	if (path === '/watchproviders/regions') return json([['CA', 'Canada'], ['NO', 'Norway'], ['PT', 'Portugal'], ['GB', 'United Kingdom'], ['US', 'United States of America']].map(([iso_3166_1, english_name]) => ({ iso_3166_1, english_name })));
	if (/^\/watchproviders\/(movies|tv)$/.test(path)) return json(STREAMERS.map((name, i) => ({ id: i + 1, name, logoPath: null, displayPriority: i })));
	if (path === '/languages') return json([['en', 'English'], ['fr', 'French'], ['no', 'Norwegian'], ['pt', 'Portuguese']].map(([iso_639_1, english_name]) => ({ iso_639_1, english_name })));
	if (path === '/search/keyword') return json({ results: WORDS.filter((w) => has(w, q.get('query') ?? '')).map((name) => ({ id: WORDS.indexOf(name) + 1, name })) });
	const [, field, number, all] = path.match(/^\/(person|discover\/movies\/studio|discover\/tv\/network)\/(\d+)(\/combined_credits)?$/) ?? [];
	const who = field === 'person' && TROUPE.find((p) => p.id === Number(number));
	if (who && all) return json({ cast: ALL.flatMap((t) => castOf(t.n).filter((c) => c.id === who.id).map((c) => ({ ...result(t), character: c.role, episodeCount: 8 }))), crew: ALL.flatMap((t) => crewOf(t.n).filter((c) => c.id === who.id).map((c) => ({ ...result(t), job: c.job }))).concat(who.field === 'Acting' ? ALL.filter((t) => t.n % 9 === who.id % 9 && !castOf(t.n).some((c) => c.id === who.id)).map((t, i) => ({ ...result(t), job: ['Producer', 'Stunt Coordinator', 'Executive Producer', 'Writer'][i % 4] })) : []) });
	if (who) return json({ id: who.id, name: who.name, birthday: `${who.born}-05-04`, knownForDepartment: who.field, biography: bioOf(who), profilePath: photoOf(who), adult: false });
	const from = field && field !== 'person' && (field.includes('tv') ? NETWORKS : STUDIOS).find((s) => s.id === Number(number));
	if (from) return json({ [field.includes('tv') ? 'network' : 'studio']: company(from), results: q.get('page') === '1' ? ALL.filter((t) => t.kind === (field.includes('tv') ? 'tv' : 'movie') && studioOf(t.n) === from).toSorted((x, y) => y.rating - x.rating).map(result) : [] });
	const [, kind, id, more] = path.match(/^\/(movie|tv)\/(\d+)(\/recommendations|\/ratings)?$/) ?? [];
	const t = kind && ALL.find((t) => t.kind === kind && t.tmdb === Number(id));
	if (t && more === '/ratings') return json({ title: t.title, criticsScore: Math.round(t.rating * 10 + (t.n % 11)), audienceScore: Math.round(t.rating * 10 - (t.n % 7)) });
	if (t && more) return list(alike(t));
	if (t) return json({
		...result(t), ...(SERIES.includes(t.art) ? { collection: { id: 1, name: 'Rusty & June Collection' } } : {}), imdbId: `tt${t.tmdb}`, externalIds: { imdbId: `tt${t.tmdb}`, ...(t.kind === 'tv' ? { tvdbId: t.tvdb } : {}) }, genres: t.genres.map((name) => ({ id: genreId(name), name })), credits: { cast: castOf(t.n).map((c) => ({ id: c.id, name: c.name, character: c.role, profilePath: photoOf(c, true) })), crew: crewOf(t.n).map((c) => ({ id: c.id, name: c.name, job: c.job, profilePath: photoOf(c, true) })) },
		...(t.soon ? {} : { watchProviders: [{ iso_3166_1: 'CA', flatrate: [t.n % STREAMERS.length, (t.n * 7) % STREAMERS.length].map((i) => ({ id: i + 1, name: STREAMERS[i], logoPath: null, displayPriority: i })) }] }),
		...(t.kind === 'tv' ? { networks: [company(studioOf(t.n))] } : { productionCompanies: [company(studioOf(t.n))] }),
		...(t.kind === 'movie' ? { runtime: t.minutes } : { status: statusOf(t), numberOfSeasons: t.seasons.length, seasons: t.seasons.map((episodeCount, i) => ({ seasonNumber: i + 1, name: `Season ${i + 1}`, episodeCount, airDate: day(episodes(t).find((e) => e.season === i + 1)!.at) })) })
	});
	const [, tv, season] = path.match(/^\/tv\/(\d+)\/season\/(\d+)$/) ?? [];
	const show = tv && ALL.find((t) => t.kind === 'tv' && t.tmdb === Number(tv));
	if (show) return json({ episodes: episodes(show).filter((e) => e.season === Number(season)).map((e) => ({ episodeNumber: e.number, name: e.title, airDate: iso(e.at).slice(0, 10) })) });
	const limits = path.match(/^\/user\/(\d+)\/settings\/permissions$/);
	if (limits) {
		if (method === 'POST') may.set(Number(limits[1]), (parsed(a) as { permissions: number }).permissions);
		return json({ permissions: may.get(Number(limits[1])) ?? 0 });
	}
	const whose = Number(path.match(/^\/user\/(\d+)\/quota$/)?.[1]);
	if (whose) return json(whose === 2 ? { movie: { limit: 5, used: 3, remaining: 2, days: 7, restricted: false }, tv: {} } : { movie: {}, tv: {} });
	if (path === '/settings/jobs/availability-sync/run') return json({});
	const banned = path.match(/^\/blocklist(?:\/(\d+))?$/);
	if (banned && method === 'GET') return json({ results: blocked.map((b) => ({ tmdbId: b.t.tmdb, mediaType: b.t.kind, title: b.t.title, user: account(b.by), createdAt: iso(b.at) })) });
	if (banned) {
		const sent = method === 'POST' ? (parsed(a) as { tmdbId: number; mediaType: string; user: number }) : { tmdbId: Number(banned[1]), mediaType: q.get('mediaType'), user: 0 };
		const t = ALL.find((t) => t.kind === sent.mediaType && t.tmdb === sent.tmdbId);
		if (!t) return json({ message: 'Not found' }, 404);
		blocked = blocked.filter((b) => b.t !== t);
		if (method === 'POST') blocked.unshift({ t, by: sent.user, at: Date.now() });
		return empty(method === 'POST' ? 201 : 204);
	}
	const about = path.match(/^\/media\/(\d+)(?:\/unknown)?$/);
	if (about) return (requests = requests.filter((r) => method !== 'DELETE' || r.t.n + 1 !== Number(about[1]))), json({});
	const service = path.match(/^\/service\/(?:radarr|sonarr)(\/\d+)?$/);
	const server = { id: 0, name: 'Main', is4k: false, isDefault: true, activeProfileId: 4, activeDirectory: path.includes('radarr') ? '/data/movies' : '/data/tv' };
	if (service) return json(service[1] ? { server, profiles: PROFILES } : [server]);
	if (path === '/request' && method === 'GET') return json({ results: q.get('filter') === 'unavailable' ? (Number(q.get('skip') ?? 0) ? [] : requests.filter((r) => r.status < 3 && mediaOf(r.t)?.status !== 5).map(asked)) : requests.toSorted((x, y) => y.changed - x.changed).map(asked) });
	if (path === '/request') {
		const sent = parsed(a) as { mediaType: string; mediaId: number; seasons?: number[] };
		const t = ALL.find((t) => t.kind === sent.mediaType && t.tmdb === sent.mediaId);
		if (!t) return json({ message: 'Not found' }, 404);
		if (t.kind === 'movie' && requests.some((r) => r.t === t && r.status < 3)) return json({ message: 'Request for this media already exists.' }, 409);
		const r = ask(t, me, 1, 0, sent.seasons ?? []);
		if (may.get(me)! & (2 | 16 | 128 | (t.kind === 'movie' ? 256 : 512))) approve(r);
		return json(asked(r), 201);
	}
	const act = path.match(/^\/request\/(\d+)(?:\/(approve|decline|retry))?$/);
	const r = act && requests.find((r) => r.id === Number(act[1]));
	if (!r) return json({ message: 'Not found' }, 404);
	if (method === 'DELETE') return (requests = requests.filter((x) => x !== r)), empty();
	if (method === 'PUT') {
		const sent = parsed(a) as { profileId?: number; seasons?: number[] };
		Object.assign(r, { profile: sent.profileId ?? r.profile, seasons: sent.seasons ?? r.seasons });
	}
	if (act[2] === 'decline') Object.assign(r, { status: 3, changed: Date.now() });
	else if (act[2]) approve(r);
	return json(asked(r));
};

// ---- What was watched.

const PLAYS: [who: number, art: string, part: [number, number] | null, hours: number, percent: number][] = [
	[1, 'longtide', null, 0.7, 34], [1, 'signal', [2, 3], 21, 100], [1, 'signal', [2, 2], 45, 100], [1, 'pawn', null, 70, 98], [1, 'racer', null, 96, 41], [1, 'bearup', [2, 4], 120, 100],
	[2, 'foxes', [2, 2], 5, 100], [2, 'racer', null, 28, 97], [2, 'kitchen', [3, 5], 50, 96], [2, 'orbit', null, 74, 99], [2, 'weather', [1, 8], 99, 100],
	[3, 'bakery', null, 1.2, 62], [3, 'radio', [2, 4], 26, 100], [3, 'umbrella', null, 48, 99], [3, 'kitchen', [3, 5], 52, 100],
	[4, 'signal', [2, 3], 18, 100], [4, 'umbrella', null, 40, 95], [4, 'orbit', null, 90, 97], [4, 'bearup', [2, 6], 130, 100],
	[0, 'signal', [2, 3], 24, 100], [0, 'train', null, 60, 98], [0, 'umbrella', null, 88, 100], [0, 'maple', [3, 3], 110, 100], [0, 'comet', null, 140, 96]
];
const plays = PLAYS.map(([who, art, part, hours, percent]) => {
	const t = called(art);
	return {
		user_id: PEOPLE[who].plex, date: seconds(start - hours * HOUR), percent_complete: percent, watched_status: percent > 84 ? 1 : 0,
		...(part ? { media_type: 'episode', title: episodeName(t.n, ...part), full_title: `${t.title} - ${episodeName(t.n, ...part)}`, grandparent_title: t.title, parent_media_index: part[0], media_index: part[1], rating_key: `9${episodeId(t, ...part)}`, grandparent_rating_key: t.key } : { media_type: 'movie', title: t.title, full_title: t.title, rating_key: t.key })
	} as Record<string, string | number>;
});
const tautulli: Service = ({ path, q }) => {
	if (path === '/status') return json({ result: 'success' });
	const say = (data: unknown) => json({ response: { result: 'success', message: null, data } });
	const cmd = q.get('cmd');
	if (cmd === 'get_server_info') return say({ pms_identifier: 'demo', pms_name: 'House' });
	const long = Number(q.get('time_range'));
	const graph = (categories: string[], movies: (i: number) => number, tv: (i: number) => number) => say({ categories, series: [{ name: 'TV', data: categories.map((_, i) => tv(i)) }, { name: 'Movies', data: categories.map((_, i) => movies(i)) }] });
	if (cmd === 'get_plays_by_date') return graph(Array.from({ length: long }, (_, i) => day(on(i + 1 - long, 12))), (i) => [2, 1, 3, 2, 5, 7, 6][i % 7] + Number(i > 6), (i) => [6, 8, 7, 9, 8, 12, 14][i % 7] + (i > 6 ? 2 : 0));
	if (cmd === 'get_plays_by_hourofday') return graph(Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')), (i) => [3, 1, 0, 0, 0, 0, 0, 1, 2, 3, 4, 4, 5, 6, 7, 7, 6, 8, 12, 19, 24, 18, 11, 6][i], (i) => [7, 3, 1, 0, 0, 1, 4, 9, 11, 9, 8, 9, 13, 12, 11, 14, 19, 24, 30, 41, 47, 44, 29, 15][i]);
	if (cmd === 'get_plays_by_stream_type') return say({ categories: [''], series: [{ name: 'Direct Play', data: [402] }, { name: 'Direct Stream', data: [61] }, { name: 'Transcode', data: [87] }] });
	if (cmd === 'get_home_stats' && q.get('stat_id') === 'most_concurrent') return say({ stat_id: 'most_concurrent', rows: [{ title: 'Concurrent Streams', count: 6, started: seconds(on(-9, 20, 42)) }, { title: 'Concurrent Transcodes', count: 2, started: seconds(on(-9, 20, 50)) }] });
	if (cmd === 'get_home_stats' && q.get('stat_id') === 'top_users') return say({ stat_id: 'top_users', rows: PEOPLE.map((p, i) => ({ friendly_name: p.name, user_id: p.plex, total_plays: 90 - i * 14, total_duration: [58, 47, 31, 22, 9][i] * 3600 })) });
	if (cmd === 'get_home_stats' && q.get('stat_id')!.startsWith('top_')) {
		const kind = q.get('stat_id') === 'top_tv' ? 'tv' : 'movie';
		const seen = (t: Known) => plays.filter((p) => p.rating_key === t.key || p.grandparent_rating_key === t.key).length;
		// Every third title that nobody watched this week was forgotten a while ago.
		const rows = ALL.filter((t) => t.kind === kind && !t.soon).map((t) => ({ title: t.title, year: year(t), rating_key: t.key, grandparent_rating_key: kind === 'tv' ? t.key : '', total_plays: seen(t) * (kind === 'tv' ? 9 : 3) + (t.n % 4) + 1, last_play: !seen(t) && t.n % 3 === 0 ? Date.parse(unwatched(t)) / 1000 : seconds(start - (t.n % 25) * DAY) }));
		return say({ stat_id: q.get('stat_id'), rows: rows.filter((r) => r.last_play * 1000 > start - long * DAY).toSorted((a, b) => b.total_plays - a.total_plays).slice(0, Number(q.get('stats_count'))) });
	}
	if (cmd === 'get_home_stats') {
		const shows = q.get('stat_id') === 'popular_tv';
		const by = new Map<string, Set<unknown>>();
		for (const p of plays) if (shows === (p.media_type === 'episode')) { const key = String(shows ? p.grandparent_rating_key : p.rating_key); by.set(key, (by.get(key) ?? new Set()).add(p.user_id)); }
		return say([{ stat_id: q.get('stat_id'), rows: [...by].map(([key, who]) => ({ rating_key: key, ...(shows ? { grandparent_rating_key: key } : {}), users_watched: who.size, total_plays: who.size * 2 })) }]);
	}
	const mine = plays.filter((p) => ['user_id', 'rating_key', 'grandparent_rating_key'].every((f) => !q.get(f) || q.get(f)!.split(',').includes(String(p[f]))) && (!q.get('after') || Number(p.date) * 1000 >= Date.parse(q.get('after')!)));
	if (q.get('order_dir') === 'asc') return say({ recordsFiltered: 1, data: [{ media_type: 'movie', title: ALL[0].title, date: seconds(start - 900 * DAY) }] });
	return say({ recordsFiltered: mine.length, data: mine.toSorted((a, b) => Number(b.date) - Number(a.date)).slice(0, Number(q.get('length') ?? 25)) });
};

// ---- PrunerrXT.

const leaving = new Map([['winter', 5], ['globe', 9], ['tea', 12]].map(([art, days]) => [called(String(art)).n + 1, Number(days)]));
const safe = new Set([called('dog').n + 1]);
const unwatched = (t: Known) => iso(start - (150 + t.n * 9) * DAY);
const prunerrxt: Service = (a) => {
	const { method, path, q } = a;
	const there = inPlex();
	const entry = (k: Kept) => { const id = k.t.n + 1; return { id: String(id), type: k.t.kind, title: k.t.title, plexId: k.t.key, tmdbId: k.t.tmdb, tvdbId: k.t.kind === 'tv' ? k.t.tvdb : null, status: safe.has(id) ? 'protected' : leaving.has(id) ? 'queued' : 'active', isProtected: safe.has(id), protectedByCollection: null, lastWatched: unwatched(k.t) }; };
	if (path === '/api/library')
		return json({ success: true, data: { items: there.map(entry).filter((e) => (!q.get('status') || e.status === q.get('status')) && (!q.get('type') || (q.get('type') === 'show' ? 'tv' : 'movie') === e.type) && has(e.title, q.get('search') ?? '')) } });
	if (path === '/api/queue') {
		const data = there.filter((k) => leaving.has(k.t.n + 1)).map((k) => ({ id: String(k.t.n + 1), mediaItemId: String(k.t.n + 1), kind: 'media', title: k.t.title, type: k.t.kind, size: [...k.files.values()].reduce((n, f) => n + f.size, 0), daysRemaining: leaving.get(k.t.n + 1), deletionAction: 'unmonitor_and_delete', held: false }));
		return json({ success: true, data, total: data.length, summary: { totalItems: data.length } });
	}
	const [, id, what] = path.match(/^\/api\/(?:library|queue)\/(\d+)(?:\/(protect|mark-deletion))?$/) ?? [];
	if (!id) return;
	if (what === 'mark-deletion') leaving.set(Number(id), (parsed(a) as { gracePeriodDays: number }).gracePeriodDays);
	else leaving.delete(Number(id));
	if (what === 'protect') safe[method === 'POST' ? 'add' : 'delete'](Number(id));
	return json({ success: true });
};

// ---- OpenDVR.

const CHANNELS: [string, string][] = [['5.1', 'Harbour TV'], ['7.1', 'City TV'], ['9.1', 'Channel North'], ['11.1', 'Garden One']];
const PROGRAMMES: [title: string, minutes: number, text: string, art?: string][] = [
	['Harbour News', 60, 'What happened today, and what the tide brought in.'], ['The Island Post', 60, called('parcel').text, 'parcel'], ['Quiz Night', 30, 'Three teams, one buzzer that works.'], ['Harbourmouth', 60, called('harbour').text, 'harbour'], ['Hedge Maze', 60, called('maze').text, 'maze'],
	['The Weather at Length', 30, 'Clouds, and more about clouds.'], ['Night Bus', 60, called('nightbus').text, 'nightbus'], ['Glass Mountain', 120, called('glass').text, 'glass'], ['Bread for Beginners', 30, 'Today: the crust.'], ['Ghost Stories for Beginners', 60, called('campfire').text, 'campfire'], ['Sunday Match', 120, 'Two teams and a great deal of mud.', 'football']
];
const guide = CHANNELS.flatMap(([channel, channelName], c) => {
	const list = [];
	for (let at = on(0, 6), i = c * 3; at < on(6, 0); i++) {
		const [title, minutes, synopsis, art] = PROGRAMMES[(i * 5 + c) % PROGRAMMES.length];
		const n = Math.floor((at - on(0, 6)) / DAY) + 1;
		list.push({ channel, channelName, art, program: { title, start: seconds(at), end: seconds(at) + minutes * 60, synopsis, seriesId: `S-${title}`, new: i % 3 === 0, ...(minutes === 60 && art ? { episodeNumber: `S02E0${n}`, episodeTitle: episodeName(i, 2, n) } : {}) } });
		at += minutes * 60_000;
	}
	return list;
});
const tape = (id: string, title: string, art: string, days: number, hour: number, minutes: number, extra: object = {}) => { const airing = seconds(on(-days, hour)); return { id, title, channel: '5.1', channelName: 'Harbour TV', synopsis: PROGRAMMES.find((p) => p[0] === title)?.[2] ?? '', imageUrl: `https://image.tmdb.org/t/p/w1280/${art}-wide.jpg`, airing, airingEnd: airing + minutes * 60, start: airing, end: airing + minutes * 60, durationSec: minutes * 60, status: 'ready', ...extra }; };
const live = seconds(start - 20 * 60_000);
const recordings = [
	tape('r1', 'Hedge Maze', 'maze', 0, 20, 60, { status: 'recording', airing: live, airingEnd: live + 3600, start: live, end: live + 3600, durationSec: 0 }),
	tape('r2', 'The Island Post', 'parcel', 1, 20, 60), tape('r3', 'Glass Mountain', 'glass', 2, 21, 117), tape('r4', 'Night Bus', 'nightbus', 3, 22, 60), tape('r5', 'Harbourmouth', 'harbour', 4, 21, 60), tape('r6', 'Harbourmouth', 'harbour', 11, 21, 60), tape('r7', 'Ghost Stories for Beginners', 'campfire', 6, 19, 60), tape('r8', 'Sunday Match', 'football', 8, 15, 120)
];
type Tape = (typeof recordings)[number] & { ruleId?: string };
let rules = [{ id: 'p1', title: 'The Island Post', seriesId: 'S-The Island Post', newOnly: true }, { id: 'p2', title: 'Harbourmouth', seriesId: 'S-Harbourmouth', newOnly: true }];
let lastTape = 10;
const planned = (g: (typeof guide)[number], ruleId?: string): Tape => ({ ...tape(`t${++lastTape}`, g.program.title, g.art ?? '', 0, 0, 0), channel: g.channel, channelName: g.channelName, airing: g.program.start, airingEnd: g.program.end, start: g.program.start, end: g.program.end + 180, status: 'scheduled', ...(ruleId ? { ruleId } : {}) });
const ahead = (title: string) => guide.filter((g) => g.program.title === title && g.program.new && g.program.start * 1000 > Date.now()).slice(0, 2);
let upcoming: Tape[] = [recordings[0], ...rules.flatMap((r) => ahead(r.title).map((g) => planned(g, r.id))), ...ahead('Sunday Match').slice(0, 1).map((g) => planned(g))];
const opendvr: Service = (a) => {
	const { method, path, q } = a;
	if (path === '/api/me') return json({ enabled: true, admin: true, user: { name: 'API token' } });
	if (path === '/api/channels') return json(CHANNELS.map(([guideNumber, guideName]) => ({ guideNumber, guideName })));
	if (path === '/api/guide/search') return json(guide.filter(({ program: p }) => p.end * 1000 > Date.now() && has(`${p.title} ${p.synopsis}`, q.get('q') ?? '')).slice(0, 100));
	const [, kind, id] = path.match(/^\/api\/dvr\/(recordings|rules)(?:\/([^/]+))?$/) ?? [];
	const byTime = () => upcoming.toSorted((x, y) => x.airing - y.airing);
	if (kind === 'recordings') {
		if (method === 'GET') return id ? json([...upcoming, ...recordings].find((r) => r.id === id) ?? {}) : json(q.get('status') === 'upcoming' ? byTime() : recordings);
		if (method === 'DELETE') return (upcoming = upcoming.filter((r) => r.id !== id)), recordings.splice(0, recordings.length, ...recordings.filter((r) => r.id !== id || r.status !== 'recording')), empty();
		const sent = parsed(a) as { channel: string; airing: number };
		const g = guide.find((g) => g.channel === sent.channel && g.program.start === sent.airing);
		if (!g) return json({ error: 'no programme at that time' }, 400);
		const r = planned(g);
		upcoming.push(r);
		return json(r);
	}
	if (kind === 'rules') {
		if (method === 'GET') return json(rules);
		if (method === 'DELETE') return (rules = rules.filter((r) => r.id !== id)), (upcoming = upcoming.filter((r) => r.ruleId !== id)), empty();
		const sent = parsed(a) as { title: string; seriesId?: string };
		const r = { id: `p${++lastTape}`, title: sent.title, seriesId: sent.seriesId ?? '', newOnly: true };
		rules.push(r);
		upcoming.push(...ahead(r.title).filter((g) => !upcoming.some((u) => u.channel === g.channel && u.airing === g.program.start)).map((g) => planned(g, r.id)));
		return json(r);
	}
};

// ---- The sign-in provider. A code says who it is for, so nothing has to be remembered.

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
/** The code that the pretend sign-in page gives back. */
export const codeFor = (sub: string, nonce: string) => b64({ sub, nonce });
const signIn: Service = ({ path, headers, body }) => {
	const at = new URL(SIGN_IN).origin;
	if (path.endsWith('/.well-known/openid-configuration')) return json({ issuer: SIGN_IN, authorization_endpoint: `${at}/authorize`, token_endpoint: `${at}/token`, userinfo_endpoint: `${at}/userinfo`, jwks_uri: `${at}/jwks`, response_types_supported: ['code'], id_token_signing_alg_values_supported: ['RS256'], code_challenge_methods_supported: ['S256'] });
	if (path === '/token') {
		const form = new URLSearchParams(body);
		const { sub, nonce } = JSON.parse(Buffer.from(form.get('code') ?? form.get('refresh_token') ?? '', 'base64url').toString()) as { sub: string; nonce?: string };
		const now = seconds(Date.now());
		return json({ access_token: b64(sub), token_type: 'Bearer', expires_in: 300, refresh_token: b64({ sub }), id_token: `${b64({ alg: 'RS256' })}.${b64({ iss: SIGN_IN, aud: 'arrhouse', sub, iat: now, exp: now + 300, ...(nonce ? { nonce } : {}) })}.${b64('demo')}` });
	}
	if (path === '/userinfo') {
		const p = PEOPLE.find((p) => p.sub && b64(p.sub) === headers.get('authorization')?.replace(/^Bearer /i, ''));
		return p ? json({ sub: p.sub, name: p.name, email: p.email, groups: p.groups }) : empty(401);
	}
};

// ---- The other apps, which only have an icon.

const glyphs: Record<string, [colour: string, drawing: string]> = {
	photos: ['#2f6f8f', '<circle cx="66" cy="30" r="9" fill="#ffd27a"/><path d="M14 76 40 38l18 24 10-12 18 26z" fill="#fff"/>'],
	recipes: ['#b4552d', '<path d="M28 44h44v10a22 22 0 0 1-44 0z" fill="#fff"/><path d="M40 36c-5-6 5-8 0-15M52 36c-5-6 5-8 0-15M64 36c-5-6 5-8 0-15" stroke="#fff" stroke-width="4" fill="none"/>'],
	files: ['#3a5fa8', '<path d="M18 28h24l8 10h32v36H18z" fill="#fff"/>'],
	books: ['#7a4b8c', '<path d="M20 26q16-6 30 4 14-10 30-4v46q-16-6-30 4-14-10-30-4z" fill="#fff"/><path d="M50 30v46" stroke="#7a4b8c" stroke-width="4"/>'],
	music: ['#a83a55', '<path d="M40 70V28l32-6v40" stroke="#fff" stroke-width="7" fill="none"/><circle cx="32" cy="70" r="10" fill="#fff"/><circle cx="64" cy="63" r="10" fill="#fff"/>'],
	calendar: ['#2f7d5b', '<rect x="20" y="26" width="60" height="52" rx="7" fill="#fff"/><path d="M20 42h60" stroke="#2f7d5b" stroke-width="5"/><path d="M36 18v14M64 18v14" stroke="#fff" stroke-width="6"/>'],
	games: ['#4b4f9c', '<rect x="24" y="24" width="52" height="52" rx="10" fill="#fff"/><g fill="#4b4f9c"><circle cx="38" cy="38" r="5"/><circle cx="62" cy="62" r="5"/><circle cx="50" cy="50" r="5"/></g>'],
	rules: ['#8a6a2f', '<path d="M18 50 50 22l32 28h-8v28H26V50z" fill="#fff"/>'],
	tv: ['#3d6b6b', '<rect x="18" y="30" width="64" height="44" rx="6" fill="#fff"/><path d="M36 18l14 12 14-12" stroke="#fff" stroke-width="5" fill="none"/><circle cx="50" cy="52" r="9" fill="#d1432f"/>']
};
export const APPS: { site: string; name: string; about: string; group: string }[] = [
	{ site: 'photos', name: 'Photos', about: 'Family albums', group: 'Everyday' }, { site: 'recipes', name: 'Recipes', about: 'What’s for dinner', group: 'Everyday' }, { site: 'files', name: 'Files', about: 'Shared documents', group: 'Everyday' }, { site: 'books', name: 'Books', about: 'Read and listen', group: 'Everyday' }, { site: 'music', name: 'Music', about: 'Songs for the kitchen', group: 'Everyday' },
	{ site: 'calendar', name: 'Calendar', about: 'Who is where', group: 'House' }, { site: 'games', name: 'Game night', about: 'Next one on Friday', group: 'House' }, { site: 'rules', name: 'House rules', about: 'Wi-Fi, bins and spare keys', group: 'House' }, { site: 'tv', name: 'TV recorder', about: 'Live TV and recordings', group: 'House' }
];
const app = (site: string): Service => ({ path }) => {
	const [colour, drawing] = glyphs[site];
	if (path === '/icon.svg') return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="256" height="256"><rect width="100" height="100" rx="22" fill="${colour}"/>${drawing}</svg>`, { headers: { 'content-type': 'image/svg+xml' } });
	if (path === '/') return new Response(`<head><title>${APPS.find((a) => a.site === site)!.name}</title><link rel="icon" type="image/svg+xml" sizes="any" href="/icon.svg"></head>`, { headers: { 'content-type': 'text/html' } });
};

// ---- OPNsense. The whole house sends 45 Mbps, with the 30 of Plex in it.

const opnsense: Service = ({ path }) => {
	if (path !== '/api/diagnostics/traffic/interface') return;
	const time = Date.now() / 1000;
	const wan = Math.round(((time - start / 1000) * 45_000_000 + 900_000 * Math.sin(time / 40)) / 8);
	return json({ interfaces: { lan: { name: 'LAN', 'bytes transmitted': String(wan * 6) }, wan: { name: 'WAN', 'bytes transmitted': String(wan) } }, time });
};

// ---- Anywhere a backup is sent.

const folder = new Set<string>();
const webdav: Service = ({ method, url, path }) => {
	const name = decodeURIComponent(path.split('/').at(-1)!);
	if (method === 'PUT') folder.add(name);
	if (method === 'DELETE') folder.delete(name);
	if (method !== 'PROPFIND') return empty(method === 'MKCOL' ? 405 : 201);
	return new Response(`<d:multistatus xmlns:d="DAV:">${['', ...folder].map((f) => `<d:response><d:href>${url.pathname}${encodeURIComponent(f)}</d:href></d:response>`).join('')}</d:multistatus>`, { status: 207, headers: { 'content-type': 'application/xml' } });
};

// ---- The files of IMDb and TMDB.

const zipped = (lines: string[]) => new Response(gzipSync(lines.join('\n')));
const imdb: Service = () => zipped(ALL.map((t) => `tt${t.tmdb}\t${t.rating.toFixed(1)}\t${900 + t.n * 77}`));
/** Of the people in the casts, every fourth is a star, and every fifth came from nowhere this month. The rest is other people. */
const famous: Service = ({ path }) => {
	const [month, date, year] = path.match(/\d+/g)!.map(Number);
	const before = Date.now() - Date.UTC(year, month - 1, date) > 15 * 24 * HOUR;
	const popular = (id: number) => (id > 224 ? 5 : id % 4 === 0 ? 50 : id % 5 === 0 && !before ? 30 : 1);
	return zipped(Array.from({ length: 7000 }, (_, i) => `{"adult":false,"id":${i + 1},"name":"","popularity":${popular(i + 1)}}`));
};

const HOSTS: Record<string, Service> = {
	'datasets.imdbws.com': imdb, 'files.tmdb.org': famous,
	...Object.fromEntries(Object.entries({ plex, sonarr: arr('tv'), radarr: arr('movie'), seerr, tautulli, sabnzbd, prunerrxt, opendvr, opnsense }).map(([id, answer]) => [new URL(PLACES[id as keyof typeof PLACES]).host, answer])),
	'plex.tv': plexTv, 'image.tmdb.org': ({ path }) => pictureAt(path), 'artworks.thetvdb.com': ({ path }) => pictureAt(path), [new URL(SIGN_IN).host]: signIn,
	[`plex.${DOMAIN}:32400`]: () => new Response('ok'),
	...Object.fromEntries(Object.keys(glyphs).map((site) => [`${site}.${DOMAIN}`, app(site)]))
};

/** Takes the place of `fetch`. An address that isn't part of this world answers the way a wrong one does. */
export async function answer(input: string | URL | Request, init?: RequestInit): Promise<Response> {
	const request = new Request(input, init);
	const url = new URL(request.url);
	const service = ['PUT', 'MKCOL', 'PROPFIND', 'DELETE'].includes(request.method) && request.headers.get('authorization')?.startsWith('Basic ') ? webdav : HOSTS[url.host];
	if (!service) throw new TypeError('fetch failed', { cause: Object.assign(new Error('This is a demo'), { code: url.hostname === new URL(HOUSE).hostname ? 'ECONNREFUSED' : 'ENOTFOUND' }) });
	tick();
	const response = service({ method: request.method, url, path: url.pathname, q: url.searchParams, headers: request.headers, body: service === webdav ? '' : await request.text() }) ?? json({ message: 'Not found' }, 404);
	return Object.defineProperty(response, 'url', { value: url.href });
}
