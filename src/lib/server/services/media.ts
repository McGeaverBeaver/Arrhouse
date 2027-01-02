import { createHash } from 'node:crypto';
import type { SessionUser } from '#lib/types.ts';
import { atomically, db } from '../db.js';
import { normalise } from '../text.js';
import { nearest } from '../typos.js';
import { connection, mediaServer, serverName } from './connections.js';
import { ServiceError } from './http.js';
import * as jellyfin from './jellyfin.js';
import { correct, type OnDisk } from './matches.js';
import * as plex from './plex.js';

/**
 * The media server of this site, whichever it is. The rest of the app only asks here. What Plex and Jellyfin each
 * need is in their own files, and both offer the same functions.
 */
const server = () => (mediaServer() === 'jellyfin' ? jellyfin : plex);

export interface Item {
	key: string;
	section: string;
	type: 'movie' | 'show';
	title: string;
	year: number | null;
	summary: string;
	genre: string;
	/** All that the server names, with a bar between them. */
	genres: string;
	/** Milliseconds. */
	duration: number | null;
	seasons: number | null;
	thumb: string | null;
	art: string | null;
	guids: string;
	/** Seconds. */
	added_at: number;
	/** The studios of a movie, or the networks of a show, as `studioNames` writes them. */
	studios: string;
	/** Of a movie, and only while the library is being read. */
	files?: OnDisk[];
}
/** Each name between two bars, so that one can be found without the others. */
export const studioNames = (names: (string | undefined)[]) => names.map((n) => normalise(n ?? '')).filter(Boolean).map((n) => `|${n}|`).join('');
/** How many episodes of a show arrived lately, and when the last one did. */
export interface Arrived { show: string; section: string; count: number; latest: number; /** Each file, and when it came. */ each: { key: string; at: number }[]; /** The key of each one, by season and number: "2x4". */ keys: Map<string, string> }
export interface Library { items: Item[]; episodes: Arrived[] }
/** `photo` is what `fetchImage` takes. */
export interface Details { cast: { name: string; role: string; photo: string }[]; seasons: { number: number; name: string; episodes: number; url: string }[] }
/** Someone's account on the media server, as an admin picks it. */
export interface Account { id: string; name: string }

export const SIZES = { poster: [360, 540], backdrop: [1600, 900], face: [185, 278] } as const;
export type Size = keyof typeof SIZES;

/** Whether there is a server to read from. */
export const mediaReady = () => connection(mediaServer()) !== null;

// ---- Library copy. Pages and search read from this, so they stay quick and work if the server is down.

const NEW_EPISODE_DAYS = 14;
let recent: Arrived[] = [];
/** The same shows by their numbers in the guides, such as "tvdb://8201". A show can be in more than one library. */
let recentBy = new Map<string, Arrived[]>();
let status: { at: number; error: string } = { at: 0, error: '' };
let running: Promise<void> | null = null;
/** Goes up when another server is connected, so what was still being read from the old one isn't kept. */
let round = 0;

export const syncStatus = () => ({ ...status, busy: running !== null });

export function syncLibrary(): Promise<void> {
	const mine = round;
	running ??= sync()
		.then(() => void (status = { at: Date.now(), error: '' }))
		.catch((error) => {
			status = { ...status, error: error instanceof ServiceError ? error.message : `${serverName()} answered in a way we did not expect.` };
			console.error('Library update failed:', error instanceof Error ? error.message : error);
		})
		.finally(() => (running = null))
		.then(() => (mine === round ? undefined : syncLibrary()));
	return running;
}

async function sync() {
	if (!mediaReady()) return;
	const mine = round;
	const { items, episodes } = await server().readLibrary(Date.now() / 1000 - NEW_EPISODE_DAYS * 86_400);
	await correct(items);
	if (mine !== round) return;
	const insert = db.prepare(
		`INSERT OR REPLACE INTO items (key, section, type, title, search, year, summary, genre, duration, seasons, thumb, art, guids, added_at, studios, genres)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	);
	atomically(() => {
		db.exec('DELETE FROM items');
		for (const i of items) insert.run(i.key, i.section, i.type, i.title, ' ' + normalise(i.title), i.year, i.summary, i.genre, i.duration, i.seasons, i.thumb, i.art, i.guids, i.added_at, i.studios, i.genres);
	});
	spelled = null;
	recent = episodes.sort((a, b) => b.latest - a.latest);
	const guids = new Map(items.map((i) => [i.key, i.guids.split(' ')]));
	recentBy = new Map();
	for (const r of recent) for (const guid of guids.get(r.show) ?? []) if (guid) recentBy.set(guid, [...(recentBy.get(guid) ?? []), r]);
}

/** After the connection changed. */
export function forgetServer() {
	round++;
	server().forget();
}
/** After the site went from one kind of server to the other. Nothing of the old library may be left. */
export function forgetLibrary() {
	round++;
	plex.forget();
	jellyfin.forget();
	db.exec('DELETE FROM items');
	spelled = null;
	recent = [];
	recentBy = new Map();
	status = { at: 0, error: '' };
}

// ---- Who may see what.

/**
 * What this person may see: everything for admins, otherwise what the server gives them. Plex shares whole libraries,
 * and Jellyfin can also leave out single titles. For those the list holds "sees:" and their account.
 * `calm` is for pages that ask again and again by themselves: an answer from a while ago will do.
 */
export async function sectionsFor(user: Pick<SessionUser, 'id' | 'email' | 'role'>, calm = false): Promise<{ sections: string[]; matched: boolean }> {
	const { sections, matched } = user.role === 'admin' ? { sections: 'all' as const, matched: true } : await server().sectionsFor(user, calm);
	return { matched, sections: sections === 'all' ? (db.prepare('SELECT DISTINCT section FROM items').all() as { section: string }[]).map((r) => r.section) : sections };
}

const VIEW = 'sees:';
export const viewOf = (account: string) => VIEW + account;

const marks = (list: unknown[]) => list.map(() => '?').join(', ');
/** The same rule for the database. */
function within(sections: string[]): { sql: string; args: string[] } {
	const views = sections.filter((s) => s.startsWith(VIEW)).map((s) => s.slice(VIEW.length));
	const whole = sections.filter((s) => !s.startsWith(VIEW));
	return {
		sql: views.length ? `(section IN (${marks(whole)}) OR key IN (SELECT key FROM sees WHERE who IN (${marks(views)})))` : `section IN (${marks(whole)})`,
		args: [...whole, ...views]
	};
}
/** And for lists that are kept in memory. */
function filterFor(sections: string[]): (key: string, section: string) => boolean {
	const { sql, args } = within(sections.filter((s) => s.startsWith(VIEW)));
	const seen = args.length ? new Set((db.prepare(`SELECT key FROM items WHERE ${sql}`).all(...args) as { key: string }[]).map((i) => i.key)) : null;
	return (key, section) => sections.includes(section) || (seen?.has(key) ?? false);
}

/** And for a single episode, which isn't in the copy of the library. */
const maySee = (key: string, section: string, sections: string[]): boolean =>
	sections.includes(section) || sections.some((s) => s.startsWith(VIEW) && db.prepare('SELECT 1 FROM sees WHERE who = ? AND key = ?').get(s.slice(VIEW.length), key) !== undefined);

/** False while the server never said who may see what. Someone who isn't found then may well be there. */
export const sharesKnown = () => !mediaReady() || server().known();
/** The accounts an admin can pick from. */
export const accountsThere = () => server().accountsThere();
/** Names that other apps may know this person's account by. */
export const accountNames = (user: Pick<SessionUser, 'id' | 'email'>) => server().accountNames(user);
/** What the server calls this person's account. Empty when none matches. */
export const accountNumber = (user: Pick<SessionUser, 'id' | 'email'>) => server().accountNumber(user);

// ---- Reading.

export function newest(type: 'movie' | 'show', sections: string[], limit: number): Item[] {
	const { sql, args } = within(sections);
	return db
		.prepare(`SELECT * FROM items WHERE type = ? AND ${sql} ORDER BY added_at DESC LIMIT ?`)
		.all(type, ...args, limit) as unknown as Item[];
}

export function newEpisodes(sections: string[], limit: number, since = 0): { item: Item; count: number }[] {
	const views = sections.filter((s) => s.startsWith(VIEW)).map((s) => s.slice(VIEW.length));
	const seen = new Set(views.flatMap((who) => (db.prepare('SELECT key FROM sees WHERE who = ?').all(who) as { key: string }[]).map((r) => r.key)));
	// Jellyfin can keep single episodes from someone who may see the show.
	return recent
		.map((r) => ({ show: r.show, at: r.each.filter((e) => e.at >= since && (sections.includes(r.section) || seen.has(e.key))).map((e) => e.at) }))
		.filter((r) => r.at.length)
		.map((r) => ({ ...r, latest: r.at.reduce((a, b) => Math.max(a, b)) }))
		.sort((a, b) => b.latest - a.latest)
		.slice(0, limit)
		.flatMap((r) => {
			const item = getItem(r.show, sections);
			return item ? [{ item, count: r.at.length }] : [];
		});
}

/** The episodes of a show that arrived in the last two weeks and this person may see, such as "2x4". Without anybody, all of them. */
export const arrivedIn = (show: string, sections?: string[]): string[] =>
	recent.filter((r) => r.show === show).flatMap((r) => [...r.keys].filter(([, key]) => !sections || maySee(key, r.section, sections)).map(([at]) => at));
/** The names of what is new since then, the newest first. */
export function arrivedLately(sections: string[], since: number): { movies: string[]; shows: string[] } {
	const { sql, args } = within(sections);
	const movies = db.prepare(`SELECT title FROM items WHERE type = 'movie' AND added_at >= ? AND ${sql} ORDER BY added_at DESC`).all(since, ...args) as { title: string }[];
	return { movies: [...new Set(movies.map((m) => m.title))], shows: [...new Set(newEpisodes(sections, Infinity, since).map((n) => n.item.title))] };
}

/**
 * Where these episodes of a show play, when all of them arrived in the last two weeks. It comes from the copy of the
 * library, so nobody is asked. Jellyfin can keep single episodes from someone who may see the show.
 */
export function arrivedAt(guid: string, season: number, first: number, last: number, sections: string[]): { item: Item; key: string } | undefined {
	for (const { show, section, keys } of recentBy.get(guid) ?? []) {
		const found = Array.from({ length: last - first + 1 }, (_, i) => keys.get(`${season}x${first + i}`) ?? '');
		if (!found.every((key) => key && maySee(key, section, sections))) continue;
		const item = getItem(show, sections);
		if (item) return { item, key: found[0] };
	}
}

export function getItem(key: string, sections: string[]): Item | undefined {
	const { sql, args } = within(sections);
	return db.prepare(`SELECT * FROM items WHERE key = ? AND ${sql}`).get(key, ...args) as unknown as Item | undefined;
}

/** Every title this person may see, with only what is needed to find them in another list. */
export function known(sections: string[]): Pick<Item, 'key' | 'type' | 'title' | 'year' | 'guids' | 'added_at'>[] {
	const { sql, args } = within(sections);
	return db.prepare(`SELECT key, type, title, year, guids, added_at FROM items WHERE ${sql}`).all(...args) as unknown as Item[];
}

/** Movies and shows are numbered separately, so the same number can be both. */
export function findByGuid(type: 'movie' | 'show', guid: string, sections: string[]): Item | undefined {
	const { sql, args } = within(sections);
	return db
		.prepare(`SELECT * FROM items WHERE type = ? AND (' ' || guids || ' ') LIKE ? AND ${sql} LIMIT 1`)
		.get(type, `% ${guid} %`, ...args) as unknown as Item | undefined;
}

/**
 * A movie in the library, by any of its numbers, or by its name where the library has no number from TMDB. 'hidden' is one
 * that only a library has that isn't shared with this person. There a name is enough, whatever its number is: a movie too
 * few is better than one that nobody should know of.
 */
export function movieHere(numbers: string[], titles: string[], year: number, sections: string[]): Item | 'hidden' | undefined {
	// A name of only signs leaves nothing to compare.
	const names = [...new Set(titles.map(normalise).filter(Boolean).map((t) => ' ' + t))];
	const found = db.prepare(`SELECT * FROM items WHERE type = 'movie' AND (${numbers.map(() => "(' ' || guids || ' ') LIKE ?").join(' OR ')}
		OR (search IN (${names.map(() => '?').join()}) AND (coalesce(year, 0) = 0 OR ? = 0 OR abs(year - ?) < 2)))`)
		.all(...numbers.map((n) => `% ${n} %`), ...names, year, year) as unknown as Item[];
	if (!found.length) return undefined;
	const may = filterFor(sections);
	const has = (i: Item) => numbers.some((n) => ` ${i.guids} `.includes(` ${n} `));
	const mine = found.filter((i) => may(i.key, i.section));
	return mine.find(has) ?? mine.find((i) => !i.guids.includes('tmdb://')) ?? (found.length > mine.length ? 'hidden' : undefined);
}

/** A show's number at TMDB by another number of it, as the library has it. Nothing says whether this person may see it. */
export function tmdbOfShow(guid: string): number {
	const show = db.prepare("SELECT guids FROM items WHERE type = 'show' AND (' ' || guids || ' ') LIKE ? LIMIT 1").get(`% ${guid} %`) as { guids: string } | undefined;
	return Number(show?.guids.match(/\btmdb:\/\/(\d+)/)?.[1] ?? 0);
}

/** Which of these numbers from TMDB are in the library. For many at once, because looking for each one means reading everything. */
export function findNumbers(type: 'movie' | 'show', numbers: Set<number>, sections: string[]): Map<number, Item> {
	const found = new Map<number, Item>();
	if (!numbers.size) return found;
	const { sql, args } = within(sections);
	for (const { key, guids } of db.prepare(`SELECT key, guids FROM items WHERE type = ? AND ${sql}`).all(type, ...args) as { key: string; guids: string }[]) {
		const id = Number(guids.match(/(?:^| )tmdb:\/\/(\d+)/)?.[1]);
		if (numbers.has(id) && !found.has(id)) found.set(id, getItem(key, sections)!);
	}
	return found;
}

/** Every copy of each of these, by its key. For many at once, like `findNumbers`. */
export function copiesOf(type: 'movie' | 'show', numbers: Set<number>, sections: string[]): Map<number, string[]> {
	const found = new Map<number, string[]>();
	if (!numbers.size) return found;
	const { sql, args } = within(sections);
	for (const { key, guids } of db.prepare(`SELECT key, guids FROM items WHERE type = ? AND ${sql}`).all(type, ...args) as { key: string; guids: string }[]) {
		const id = Number(guids.match(/(?:^| )tmdb:\/\/(\d+)/)?.[1]);
		if (numbers.has(id)) found.set(id, [...(found.get(id) ?? []), key]);
	}
	return found;
}

/** Every movie, the latest first. */
export const allMovies = (sections: string[]): Item[] => newest('movie', sections, -1);

/** What is there by a studio or a network, newest first. */
export function byStudio(name: string, sections: string[]): Item[] {
	const { sql, args } = within(sections);
	const studio = studioNames([name]);
	return studio ? (db.prepare(`SELECT * FROM items WHERE instr(studios, ?) > 0 AND ${sql} ORDER BY year DESC, added_at DESC`).all(studio, ...args) as unknown as Item[]) : [];
}

/** The keys of a title in every library this person may see. It can be in more than one. */
export function copies(type: 'movie' | 'show', tmdb: number, sections: string[]): string[] {
	const { sql, args } = within(sections);
	return (db.prepare(`SELECT key FROM items WHERE type = ? AND (' ' || guids || ' ') LIKE ? AND ${sql}`).all(type, `% tmdb://${tmdb} %`, ...args) as { key: string }[]).map((i) => i.key);
}

export function search(query: string, sections: string[], limit = 40): Item[] {
	const words = normalise(query).split(' ').filter(Boolean).slice(0, 8);
	if (!words.length || !sections.length) return [];
	const phrase = words.join(' ');
	const { sql, args } = within(sections);
	return db
		.prepare(
			`SELECT * FROM items WHERE ${words.map(() => 'search LIKE ?').join(' AND ')} AND ${sql}
			 ORDER BY search = ? DESC, search LIKE ? DESC, search LIKE ? DESC, length(search), added_at DESC LIMIT ?`
		)
		.all(...words.map((w) => `% ${w}%`), ...args, ` ${phrase}`, ` ${phrase}%`, `% ${phrase}%`, limit) as unknown as Item[];
}

/** Every title, kept in memory because comparing spelling means going through all of them. */
let spelled: Pick<Item & { search: string }, 'key' | 'section' | 'search'>[] | null = null;

/** Titles that come close to what was typed, for when nothing matches it. */
export function nearItems(query: string, sections: string[], limit: number): Item[] {
	const typed = normalise(query);
	if (typed.length < 4 || !sections.length) return [];
	spelled ??= db.prepare('SELECT key, section, search FROM items ORDER BY added_at DESC').all() as unknown as NonNullable<typeof spelled>;
	const may = filterFor(sections);
	return nearest(typed, spelled.filter((i) => may(i.key, i.section)), (i) => i.search, limit).flatMap((i) => getItem(i.key, sections) ?? []);
}

/** Whether a title is on the server, in any library. Some titles come without a number from TMDB. */
export const onServer = (type: 'movie' | 'show', tmdb: number, title: string, year: number): boolean =>
	db.prepare("SELECT 1 FROM items WHERE type = ? AND ((' ' || guids || ' ') LIKE ? OR (search = ? AND abs(coalesce(year, 0) - ?) < 2)) LIMIT 1")
		.get(type, `% tmdb://${tmdb} %`, ' ' + normalise(title), year || 0) !== undefined;

/** Every copy of a title, in any library. Without a number from TMDB it goes by its name, when that is given. */
export const onShelf = (type: 'movie' | 'show', tmdb: number, title = '', year = 0): string[] =>
	(db.prepare("SELECT key FROM items WHERE type = ? AND ((' ' || guids || ' ') LIKE ? OR (? != '' AND guids NOT LIKE '%tmdb://%' AND search = ? AND abs(coalesce(year, 0) - ?) < 2))")
		.all(type, `% tmdb://${tmdb} %`, title, ' ' + normalise(title), year || 0) as { key: string }[]).map((i) => i.key);
/** Before the library was read for the first time, nothing can be said about what is missing in it. */
export const libraryKnown = () => mediaReady() && db.prepare('SELECT 1 FROM items LIMIT 1').get() !== undefined;

/**
 * Where a title is that this person can't watch, although a copy of it is said to be there: in a library that isn't shared
 * with them, or not on the server as far as it knows. One without any number from TMDB goes by its name.
 */
export function whereabouts(type: 'movie' | 'show', tmdb: number, title: string, year: number, sections: string[]): 'hidden' | 'absent' | 'unknown' {
	const there = db.prepare("SELECT key, section FROM items WHERE type = ? AND ((' ' || guids || ' ') LIKE ? OR (guids NOT LIKE '%tmdb://%' AND search = ? AND abs(coalesce(year, 0) - ?) < 2))")
		.all(type, `% tmdb://${tmdb} %`, ' ' + normalise(title), year || 0) as { key: string; section: string }[];
	const may = filterFor(sections);
	if (there.every((i) => may(i.key, i.section))) return 'absent';
	return sharesKnown() ? 'hidden' : 'unknown';
}

/** The cast and the seasons, asked from the server itself. */
export const details = (item: Item): Promise<Details> => server().details(item);
/** Every episode of a show that is on the server. */
export function episodesOf(key: string, sections?: string[]): Promise<{ season: number; number: number }[]> {
	// With `sections` only those that this person may see. Plex shares whole libraries, so there it's all of them.
	const section = sections && getItem(key, sections)?.section;
	return server().episodesOf(key, section && !sections.includes(section) ? sections.find((s) => s.startsWith(VIEW))?.slice(VIEW.length) : undefined);
}
/** Where a title plays. */
export const playUrl = (key: string) => server().playUrl(key);

/** Changes when the artwork does, so browsers can keep pictures for a long time. */
export const imageVersion = (path: string | null) => (path ? createHash('sha256').update(path).digest('hex').slice(0, 10) : '');
export const fetchImage = (path: string, kind: Size): Promise<Response> => server().fetchImage(path, kind);
