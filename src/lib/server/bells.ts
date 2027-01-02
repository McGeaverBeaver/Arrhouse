import type { BellRow, SessionUser } from '#lib/types.ts';
import { chosen, setAlert } from './alerts.js';
import { db } from './db.js';
import { listener, tell, wants } from './push.js';
import { justTold } from './request-news.js';
import { arrivedIn, episodesOf, getItem, mediaReady, onShelf, sectionsFor, syncStatus } from './services/media.js';
import { accountFor, isOpen, requestsFor, seerrReady, titleDetails, type Kind } from './services/seerr.js';
import { plural } from './text.js';

/**
 * "Notify me": new episodes of a show, and a title that somebody else asked for. It goes by the copy of the library
 * that is read anyway, and only by what that person may see.
 */

/** `mark` is the last episode that was there, as season times 10,000 plus its number. */
interface Row { user_id: string; kind: Kind; tmdb: number; title: string; mark: number; made: number }
/** It isn't in the library yet, or it is and nobody could say how far it goes, or it wasn't there when the backup was made that was put back. */
const [NOT_HERE, UNKNOWN, WAS_NOT_HERE] = [-1, -2, -3];
/** So many for one person. */
const MOST = 300;

const rowOf = (user: string, kind: Kind, tmdb: number) => db.prepare('SELECT * FROM bells WHERE user_id = ? AND kind = ? AND tmdb = ?').get(user, kind, tmdb) as unknown as Row | undefined;
/** False when something else was quicker. */
const save = (r: Row, mark: number) => db.prepare('UPDATE bells SET mark = ? WHERE user_id = ? AND kind = ? AND tmdb = ? AND mark = ?').run(mark, r.user_id, r.kind, r.tmdb, r.mark).changes > 0;
const typeOf = (kind: Kind) => (kind === 'movie' ? 'movie' as const : 'show' as const);
const placeOf = (season: number, number: number) => (season > 0 && number >= 0 ? season * 10_000 + number : 0);
const placesIn = (key: string, sections?: string[]) => arrivedIn(key, sections).map((e) => e.split('x').map(Number)).map(([s, n]) => placeOf(s, n));
/** Specials don't count. Only what this person may see, because a later season that is kept from them would silence the others. */
const lastOf = async (keys: string[], sections: string[]) => Math.max(0, ...(await Promise.all(keys.map((key) => episodesOf(key, sections)))).flat().map((e) => placeOf(e.season, e.number)));
const seenIn = (kind: Kind, tmdb: number, sections: string[]) => onShelf(typeOf(kind), tmdb).filter((key) => getItem(key, sections));

/** Whether this person has a bell on a title, or nothing when there is nothing to hear about. */
export async function bellOf(user: SessionUser, kind: Kind, tmdb: number | null, sections: string[]): Promise<boolean | null> {
	if (!tmdb || user.kind === 'local' || !mediaReady()) return null;
	if (rowOf(user.id, kind, tmdb)) return true;
	if (kind === 'tv') return false;
	if (!seerrReady() || seenIn(kind, tmdb, sections).length) return null;
	const open = requestsFor(kind, tmdb).filter(isOpen);
	if (!open.length) return null;
	// Whoever asked hears about it anyway.
	const me = await accountFor(user).catch(() => null);
	return open.some((r) => r.requestedBy.id === me?.id) ? null : false;
}

/** The bells that are being turned on right now. That can take a while, and the last press counts. */
const starting = new Map<string, Set<{ off: boolean }>>();

export async function ring(user: SessionUser, kind: Kind, tmdb: number, on: boolean): Promise<{ ok: boolean; message: string }> {
	const key = `${user.id} ${kind} ${tmdb}`;
	if (on) {
		const mine = { off: false };
		const all = starting.get(key) ?? new Set();
		starting.set(key, all.add(mine));
		try {
			return await start(user, kind, tmdb, mine);
		} finally {
			all.delete(mine);
			if (!all.size) starting.delete(key);
		}
	} else {
		for (const other of starting.get(key) ?? []) other.off = true;
		db.prepare('DELETE FROM bells WHERE user_id = ? AND kind = ? AND tmdb = ?').run(user.id, kind, tmdb);
		return STOPPED;
	}
}
const STOPPED = { ok: true, message: 'You won’t hear about it anymore.' };

/** Turns these messages on again. What came in the meantime isn't news anymore, as far as this person may see it. */
export async function hearAgain(user: SessionUser) {
	if (chosen(user.id).follows !== false) return;
	setAlert(user.id, 'follows', true);
	const { sections } = await sectionsFor(user).catch(() => ({ sections: [] as string[] }));
	for (const r of db.prepare('SELECT * FROM bells WHERE user_id = ? AND mark >= 0').all(user.id) as unknown as Row[]) {
		// Before the library was read for the first time, or without an answer about what they may see, nobody knows what came lately.
		const last = syncStatus().at && sections.length ? Math.max(r.mark, ...seenIn(r.kind, r.tmdb, sections).flatMap((k) => placesIn(k, sections))) : UNKNOWN;
		if (last !== r.mark) save(r, last);
	}
}

async function start(user: SessionUser, kind: Kind, tmdb: number, press: { off: boolean }): Promise<{ ok: boolean; message: string }> {
	const { sections } = await sectionsFor(user);
	const now = await bellOf(user, kind, tmdb, sections);
	if (now === null) return { ok: false, message: 'There’s nothing to wait for with this one.' };
	// Pressing a bell says more than a switch from long ago.
	await hearAgain(user);
	const message = kind === 'movie' ? 'You’ll hear when it’s ready.' : 'You’ll hear about new episodes.';
	if (now) return { ok: true, message };
	if ((db.prepare('SELECT count(*) AS n FROM bells WHERE user_id = ?').get(user.id) as { n: number }).n >= MOST) return { ok: false, message: 'You follow very many already. Stop some of them in Settings first.' };
	const keys = seenIn(kind, tmdb, sections);
	const about = keys.length ? null : await titleDetails(kind, tmdb).catch(() => null);
	const title = keys.length ? getItem(keys[0], sections)!.title : (about?.title ?? about?.name ?? '');
	if (!title) return { ok: false, message: 'We can’t look that up right now. Please try again.' };
	const mark = keys.length ? await lastOf(keys, sections).catch(() => UNKNOWN) : NOT_HERE;
	if (press.off) return STOPPED;
	db.prepare('INSERT OR IGNORE INTO bells (user_id, kind, tmdb, title, mark, made) VALUES (?, ?, ?, ?, ?, ?)').run(user.id, kind, tmdb, title, mark, Date.now());
	return { ok: true, message: keys.length || kind === 'movie' ? message : 'You’ll hear when it’s ready.' };
}

export const bellsOf = (user: string): BellRow[] =>
	(db.prepare('SELECT * FROM bells WHERE user_id = ? ORDER BY title COLLATE NOCASE').all(user) as unknown as Row[]).map((r) => ({ slug: `${r.kind}-${r.tmdb}`, title: r.title, what: r.mark === NOT_HERE || r.mark === WAS_NOT_HERE ? 'When it’s ready' : 'New episodes' }));

/** Which reading of the library this was done for. */
let done = 0;
export async function tellFollowers() {
	const { at, error } = syncStatus();
	if (!mediaReady() || error || !at || at === done) return;
	done = at;
	const people = new Map<string, Promise<string[] | null>>();
	// An account may be switched off, or see less than before, so it is looked up again. Without a device nobody is told.
	const mayOf = (id: string) => people.get(id) ?? people.set(id, listener(id).then(async (user) => (user ? (await sectionsFor(user, true)).sections : null)).catch((error) => {
		// It's tried again with the next reading, and the others still hear.
		console.error('What somebody may see could not be read:', error instanceof Error ? error.message : error);
		return null;
	})).get(id)!;
	for (const r of db.prepare('SELECT * FROM bells').all() as unknown as Row[]) {
		const all = onShelf(typeOf(r.kind), r.tmdb);
		if (!all.length) {
			if (r.mark === WAS_NOT_HERE) save(r, NOT_HERE);
			continue;
		}
		// Most of the time there is nothing to do, and then nobody is looked up. What comes while it's turned off is settled in `hearAgain`.
		if (!wants(r.user_id, 'follows') || (r.mark >= 0 && !all.some((k) => placesIn(k).some((p) => p > r.mark)))) continue;
		const sections = await mayOf(r.user_id);
		if (!sections?.length) continue;
		const keys = all.filter((key) => getItem(key, sections));
		if (!keys.length) {
			if (r.mark === WAS_NOT_HERE) save(r, NOT_HERE);
			continue;
		}
		const fresh = [...new Set(keys.flatMap((k) => placesIn(k, sections)))];
		const url = `/title/${keys[0]}`;
		/** Another device of theirs can have another role, and only hears what may be seen there. */
		const there = (news: number[] = []) => async (user: SessionUser) => {
			const theirs = (await sectionsFor(user, true)).sections;
			const seen = new Set(seenIn(r.kind, r.tmdb, theirs).flatMap((k) => placesIn(k, theirs)));
			return getItem(keys[0], theirs) !== undefined && news.every((p) => seen.has(p));
		};
		const quiet = justTold(r.user_id, r.kind, r.tmdb);
		if (r.kind === 'movie') {
			// It ends with its message, and is taken away before that, so nobody hears it twice.
			const mine = db.prepare('DELETE FROM bells WHERE user_id = ? AND kind = ? AND tmdb = ?').run(r.user_id, r.kind, r.tmdb).changes > 0;
			if (mine && !quiet && r.mark !== WAS_NOT_HERE) await tell(r.user_id, { kind: 'follows', title: r.title, body: 'It’s ready to watch.', url }, there());
			continue;
		}
		if (r.mark < 0) {
			const last = await lastOf(keys, sections).catch(() => UNKNOWN);
			if (last === UNKNOWN && r.mark !== NOT_HERE) continue;
			if (save(r, last) && r.mark === NOT_HERE && !quiet) await tell(r.user_id, { kind: 'follows', title: r.title, body: 'It’s ready to watch.', url }, there());
			continue;
		}
		const news = fresh.filter((p) => p > r.mark).sort((a, b) => a - b);
		if (!news.length || !save(r, news.at(-1)!) || quiet) continue;
		const [s, n] = [Math.floor(news[0] / 10_000), news[0] % 10_000];
		await tell(r.user_id, { kind: 'follows', title: r.title, body: news.length > 1 ? `${plural(news.length, 'new episode')} to watch.` : `Season ${s}, episode ${n} is ready to watch.`, url }, there(news));
	}
}
