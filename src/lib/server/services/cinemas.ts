import { connection } from './connections.js';
import { read } from './arr.js';
import { recent } from './recent.js';

/** Which movies are out, but only in cinemas, by Radarr. That changes slowly, so Radarr is asked once an hour at most. */
const list = recent(async () => {
	const from = connection('radarr')!.url;
	const movies = await read<{ tmdbId?: number; status?: string; isAvailable?: boolean; hasFile?: boolean }[]>('radarr', '/movie', {}, 30_000);
	known = { from, ids: new Set(movies.flatMap((m) => (m.tmdbId && m.status === 'inCinemas' && m.isAvailable === false && !m.hasFile ? [m.tmdbId] : []))) };
}, () => 3600);
let known = { from: '', ids: new Set<number>() };

/** Goes by what is known now, so no page waits for it. */
export function onlyInCinemas(tmdb: number): boolean {
	const c = connection('radarr');
	if (!c) return false;
	if (known.from && known.from !== c.url) {
		list.forget();
		known = { from: '', ids: new Set() };
	}
	void list.get();
	return known.ids.has(tmdb);
}
