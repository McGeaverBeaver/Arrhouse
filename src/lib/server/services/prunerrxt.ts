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
	// It counts in days.
}, () => 300);

interface Wanted { /** Its own number, where that is known. */ copy?: string; title: string; movie: boolean; key?: string; tmdb?: number | null; tvdb?: number | null }

/** With the same title more than once: the one that leaves, or else the one that is protected. */
const rank = (k: Known) => (k.status === 'queued' ? 0 : k.isProtected ? 1 : 2);

/** PrunerrXT's own entries for a title, the one that counts first. It can have a title more than once, and doesn't know every title. */
export async function entryOf(w: Wanted): Promise<Known[]> {
	const { url, headers } = at();
	const type = w.movie ? 'movie' : 'show';
	// Plex's number can be an old one that another title has now, so it only counts where there is nothing better.
	const same = (k: Known) => {
		const [its, wanted] = w.movie ? [k.tmdbId, w.tmdb] : [k.tvdbId, w.tvdb];
		return its && wanted ? its === wanted : w.key !== undefined && String(k.plexId ?? '') === w.key;
	};
	const look = async (query: Record<string, string>) => (await getJson<{ data: { items: Known[] } }>(join(url, '/api/library', { type, ...query }), headers, 10_000)).data.items.filter((k) => (w.movie ? k.type === 'movie' : k.type === 'tv' || k.type === 'show') && same(k));
	// By its name first, which is quick. The name can be written differently there, and then all of them are looked through.
	let found = await look({ search: w.title, limit: '100' });
	if (!found.length) found = await look({ limit: '20000' });
	if (found.length < 2) return found;
	const order = ((await leaving.get()).value ?? []).map((g) => g.mediaItemId);
	const place = (k: Known) => (order.includes(k.id) ? order.indexOf(k.id) : order.length);
	const wanted = (k: Known) => (k.id === w.copy ? 0 : 1);
	return found.sort((a, b) => wanted(a) - wanted(b) || rank(a) - rank(b) || place(a) - place(b));
}
/** The same for several at once, with a single question. */
export async function entriesOf(movie: boolean): Promise<(w: Pick<Wanted, 'tmdb' | 'tvdb'>) => Known[]> {
	const { url, headers } = at();
	const { items } = (await getJson<{ data: { items: Known[] } }>(join(url, '/api/library', { type: movie ? 'movie' : 'show', limit: '20000' }), headers, 30_000)).data;
	const by = Map.groupBy(items.filter((k) => (k.type === 'movie') === movie).sort((a, b) => rank(a) - rank(b)), (k) => (movie ? k.tmdbId : k.tvdbId));
	return (w) => by.get((movie ? w.tmdb : w.tvdb) || -1) ?? [];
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

/** A whole title is protected, so no rule picks it again. A single episode is only taken off the list. This app never deletes. */
export async function keepIt(item: Leaving, who: string) {
	const { url, headers } = at();
	if (item.kind === 'episode') return void (await request(join(url, `/api/queue/${encodeURIComponent(item.id)}`), headers, 8000, { method: 'DELETE' }));
	await request(join(url, `/api/library/${encodeURIComponent(item.mediaItemId)}/protect`), { ...headers, 'content-type': 'application/json' }, 8000, { method: 'POST', body: JSON.stringify({ reason: `Kept by ${who} in ${appearance().name}` }) });
}
