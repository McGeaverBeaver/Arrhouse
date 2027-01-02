import { appearance } from '../settings.js';
import { connection } from './connections.js';
import { getJson, join, request, ServiceError } from './http.js';
import { recent } from './recent.js';

/** One title that PrunerrXT will delete after a waiting time. */
export interface Leaving {
	id: string;
	mediaItemId: string;
	kind: 'media' | 'episode';
	title: string;
	size: number;
	/** Whole days. Null when it doesn't say. */
	daysRemaining: number | null;
	deletionAction: string;
	held: boolean;
	seasonNumber?: number;
	episodeNumber?: number;
}
export interface Known { id: string; title?: string; status?: string; isProtected?: boolean; protectedByCollection?: { title: string } | null; lastWatched?: string | null; plexId?: string | null; tmdbId?: number | null; tvdbId?: number | null; type: string }
export type Goodbye = Leaving & { known?: Known };

function at() {
	const c = connection('prunerrxt');
	if (!c) throw new ServiceError('PrunerrXT is not connected.');
	return { url: c.url, headers: { 'x-api-key': c.key } };
}

export const leaving = recent(async (): Promise<Goodbye[] | null> => {
	if (!connection('prunerrxt')) return null;
	const { url, headers } = at();
	const [queue, library] = await Promise.all([
		getJson<{ data: Leaving[] }>(join(url, '/api/queue'), headers, 5000),
		// Only adds when something was last watched, so the list is still useful without it.
		getJson<{ data: { items: Known[] } }>(join(url, '/api/library', { status: 'queued', limit: '20000' }), headers, 5000).catch(() => null)
	]);
	const known = new Map(library?.data.items.map((i) => [i.id, i]));
	return queue.data
		.filter((q) => q.deletionAction !== 'unmonitor_only')
		.map((q) => ({ ...q, daysRemaining: Number.isFinite(q.daysRemaining) ? Math.max(0, Math.floor(q.daysRemaining!)) : null, known: known.get(q.mediaItemId) }))
		.sort((a, b) => (a.daysRemaining ?? 1e6) - (b.daysRemaining ?? 1e6));
	// It counts in days. Without what it knows of the titles, Home has nothing to show, so that's asked again sooner. Single episodes never have that.
}, (list) => (list?.some((g) => g.kind !== 'episode') && !list.some((g) => g.known) ? 30 : 300));

interface Wanted { /** Its own number, where that is known. */ copy?: string; title: string; movie: boolean; key?: string; tmdb?: number | null; tvdb?: number | null }

/** With the same title more than once: the one that leaves, then what can still be removed, and then what is protected. So a title only counts as protected when all of it is. */
const rank = (k: Known) => (k.status === 'queued' ? 0 : k.isProtected ? 2 : 1);
const isKind = (movie: boolean) => (k: Known) => (movie ? k.type === 'movie' : k.type === 'tv' || k.type === 'show');

async function read(movie: boolean, query: Record<string, string>, patience: number) {
	const { url, headers } = at();
	return (await getJson<{ data: { items: Known[] } }>(join(url, '/api/library', { type: movie ? 'movie' : 'show', ...query }), headers, patience)).data.items.filter(isKind(movie));
}
const everything = (movie: boolean) => read(movie, { limit: '20000' }, 30_000);
/** Everything it has is a long answer, so while somebody only looks it's asked for now and then. */
const shelves = { movie: recent(() => everything(true), () => 300), tv: recent(() => everything(false), () => 300) };
export function forgetCleanup() {
	leaving.forget();
	shelves.movie.forget();
	shelves.tv.forget();
}

/** A show can have an entry without TheTVDB's number. TMDB's finds it, from Sonarr or from the entries that have both. */
const numbersOf = (w: Pick<Wanted, 'tmdb'>, mine: Known[]) => [...new Set([w.tmdb, ...mine.map((k) => k.tmdbId)])].filter((n) => !!n) as number[];

/**
 * PrunerrXT's own entries for a title, the one that counts first. It can have a title more than once, also under another name,
 * and doesn't know every title. Before something is changed, all of it is read again.
 */
export async function entryOf(w: Wanted, change = false): Promise<Known[]> {
	if (change) forgetCleanup();
	const [all, going] = await Promise.all([shelves[w.movie ? 'movie' : 'tv'].get(), leaving.get()]);
	if (all.value === null) throw new ServiceError(all.error);
	const numbers = numbersOf(w, w.movie ? [] : all.value.filter((k) => k.tvdbId && k.tvdbId === w.tvdb));
	// Plex's number can be an old one that another title has now, so it only counts where there is nothing better.
	const same = (k: Known) => {
		if (!w.movie && k.tvdbId && w.tvdb) return k.tvdbId === w.tvdb;
		return k.tmdbId && numbers.length ? numbers.includes(k.tmdbId) : w.key !== undefined && String(k.plexId ?? '') === w.key;
	};
	const found = new Map(all.value.filter(same).map((k) => [k.id, k]));
	const order = (going.value ?? []).filter((g) => g.kind !== 'episode').map((g) => g.mediaItemId);
	if (!change) {
		for (const { known, kind } of going.value ?? []) if (kind !== 'episode' && known && isKind(w.movie)(known) && same(known)) found.set(known.id, known);
		// By its name is quick, so for those it's always how it is now.
		const now = await read(w.movie, { search: w.title, limit: '100' }, 10_000);
		if (now.length < 100) for (const k of found.values()) if (k.title?.toLowerCase().includes(w.title.toLowerCase())) found.delete(k.id);
		for (const k of now) if (same(k)) found.set(k.id, k);
	}
	const wanted = (k: Known) => (k.id === w.copy ? 0 : 1);
	const place = (k: Known) => (order.includes(k.id) ? order.indexOf(k.id) : order.length);
	return [...found.values()].sort((a, b) => wanted(a) - wanted(b) || rank(a) - rank(b) || place(a) - place(b));
}
/** The same for several at once, with a single question. */
export async function entriesOf(movie: boolean): Promise<(w: Pick<Wanted, 'tmdb' | 'tvdb'>) => Known[]> {
	const items = await everything(movie);
	const shows = Map.groupBy(movie ? [] : items.filter((k) => k.tvdbId), (k) => k.tvdbId);
	const others = Map.groupBy(items.filter((k) => k.tmdbId && (movie || !k.tvdbId)), (k) => k.tmdbId);
	return (w) => {
		const mine = (w.tvdb && shows.get(w.tvdb)) || [];
		return [...mine, ...numbersOf(w, mine).flatMap((n) => others.get(n) ?? [])].sort((a, b) => rank(a) - rank(b));
	};
}
const write = (path: string, method: string, body?: object) => {
	const { url, headers } = at();
	return request(join(url, path), { ...headers, ...(body && { 'content-type': 'application/json' }) }, 10_000, { method, ...(body && { body: JSON.stringify(body) }) });
};
const protect = (k: Known, on: boolean, who: string) => write(`/api/library/${encodeURIComponent(k.id)}/protect`, on ? 'POST' : 'DELETE', on ? { reason: `Protected by ${who} in ${appearance().name}` } : undefined);
/** Only ever with a waiting time, so there is always a way back. What happens after it is set in PrunerrXT. */
export const letGo = (k: Known, days: number) => write(`/api/library/${encodeURIComponent(k.id)}/mark-deletion`, 'POST', { gracePeriodDays: days });
const letStay = (k: Known) => write(`/api/queue/${encodeURIComponent(k.id)}`, 'DELETE');
/** What keeps a title is done to every entry of it, because one that is left could still remove it. What a collection protects stays as it is. */
export async function protectAll(all: Known[], on: boolean, who: string) {
	const some = all.filter((k) => (on ? !k.isProtected : k.isProtected && !k.protectedByCollection));
	for (const k of some.length ? some : all.slice(0, 1)) await protect(k, on, who);
}
export async function stayAll(all: Known[]) {
	for (const k of all) if (k.status === 'queued') await letStay(k);
}

/** The other entries of a title, when one of them was kept. They would still remove it. */
export async function keepOthers({ known, mediaItemId }: Goodbye, who: string) {
	let k = known;
	if (!k) {
		// The list came without what it knows of each title, so it's looked up.
		forgetCleanup();
		for (const shelf of [shelves.movie, shelves.tv]) {
			const { value, error } = await shelf.get();
			if (value === null) throw new ServiceError(error);
			k ??= value.find((o) => o.id === mediaItemId);
		}
		if (!k) return;
	}
	const all = await entryOf({ title: k.title ?? '', movie: k.type === 'movie', tmdb: k.tmdbId, tvdb: k.tvdbId }, true);
	const open = all.filter((o) => o.id !== mediaItemId && !o.isProtected);
	if (open.length) await protectAll(open, true, who);
}

/** A whole title is protected, so no rule picks it again. A single episode is only taken off the list. This app never deletes. */
export async function keepIt(item: Leaving, who: string) {
	const { url, headers } = at();
	if (item.kind === 'episode') return void (await request(join(url, `/api/queue/${encodeURIComponent(item.id)}`), headers, 8000, { method: 'DELETE' }));
	await request(join(url, `/api/library/${encodeURIComponent(item.mediaItemId)}/protect`), { ...headers, 'content-type': 'application/json' }, 8000, { method: 'POST', body: JSON.stringify({ reason: `Kept by ${who} in ${appearance().name}` }) });
}
