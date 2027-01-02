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
	daysRemaining: number;
	deletionAction: string;
	held: boolean;
	seasonNumber?: number;
	episodeNumber?: number;
}
interface Known { id: string; title?: string; status?: string; isProtected?: boolean; protectedByCollection?: { title: string } | null; lastWatched?: string | null; plexId?: string | null; tmdbId?: number | null; tvdbId?: number | null; type: string }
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
		getJson<{ data: { items: Known[] } }>(join(url, '/api/library', { status: 'queued', limit: '100' }), headers, 5000).catch(() => null)
	]);
	const known = new Map(library?.data.items.map((i) => [i.id, i]));
	return queue.data
		.filter((q) => q.deletionAction !== 'unmonitor_only')
		.map((q) => ({ ...q, known: known.get(q.mediaItemId) }))
		.sort((a, b) => a.daysRemaining - b.daysRemaining);
	// It counts in days.
}, () => 300);

interface Wanted { title: string; movie: boolean; key?: string; tmdb?: number | null; tvdb?: number | null }

/** PrunerrXT's own entry for a title. Null when it isn't connected or doesn't know the title. */
export async function entryOf(w: Wanted): Promise<Known | null> {
	const { url, headers } = at();
	const type = w.movie ? 'movie' : 'show';
	const same = (k: Known) => (w.movie ? Boolean(w.tmdb) && k.tmdbId === w.tmdb : Boolean(w.tvdb) && k.tvdbId === w.tvdb) || (w.key !== undefined && String(k.plexId ?? '') === w.key);
	const look = async (query: Record<string, string>) => (await getJson<{ data: { items: Known[] } }>(join(url, '/api/library', { type, ...query }), headers, 10_000)).data.items.find((k) => (w.movie ? k.type === 'movie' : k.type === 'tv' || k.type === 'show') && same(k));
	// By its name first, which is quick. The name can be written differently there, and then all of them are looked through.
	return (await look({ search: w.title, limit: '100' })) ?? (await look({ limit: '20000' })) ?? null;
}
/** The same for several at once, with a single question. */
export async function entriesOf(movie: boolean): Promise<(w: Pick<Wanted, 'tmdb' | 'tvdb'>) => Known | undefined> {
	const { url, headers } = at();
	const { items } = (await getJson<{ data: { items: Known[] } }>(join(url, '/api/library', { type: movie ? 'movie' : 'show', limit: '20000' }), headers, 30_000)).data;
	const by = new Map(items.filter((k) => (k.type === 'movie') === movie).map((k) => [movie ? k.tmdbId : k.tvdbId, k]));
	return (w) => by.get((movie ? w.tmdb : w.tvdb) || -1);
}
const write = (path: string, method: string, body?: object) => {
	const { url, headers } = at();
	return request(join(url, path), { ...headers, ...(body && { 'content-type': 'application/json' }) }, 10_000, { method, ...(body && { body: JSON.stringify(body) }) });
};
export const protect = (k: Known, on: boolean, who: string) => write(`/api/library/${encodeURIComponent(k.id)}/protect`, on ? 'POST' : 'DELETE', on ? { reason: `Protected by ${who} in ${appearance().name}` } : undefined);
/** Only ever with a waiting time, so there is always a way back. What happens after it is set in PrunerrXT. */
export const letGo = (k: Known, days: number) => write(`/api/library/${encodeURIComponent(k.id)}/mark-deletion`, 'POST', { gracePeriodDays: days });
export const letStay = (k: Known) => write(`/api/queue/${encodeURIComponent(k.id)}`, 'DELETE');

/** A whole title is protected, so no rule picks it again. A single episode is only taken off the list. This app never deletes. */
export async function keepIt(item: Leaving, who: string) {
	const { url, headers } = at();
	if (item.kind === 'episode') return void (await request(join(url, `/api/queue/${encodeURIComponent(item.id)}`), headers, 8000, { method: 'DELETE' }));
	await request(join(url, `/api/library/${encodeURIComponent(item.mediaItemId)}/protect`), { ...headers, 'content-type': 'application/json' }, 8000, { method: 'POST', body: JSON.stringify({ reason: `Kept by ${who} in ${appearance().name}` }) });
}
