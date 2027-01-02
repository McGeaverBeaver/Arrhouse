import { connection } from './connections.js';
import { read } from './arr.js';
import type { OnDisk } from './matches.js';
import { recent } from './recent.js';

/** What Radarr knows of its movies, for what has to be looked up for many at once. It is asked every 15 minutes at most. */
export interface Movie { tmdb: number; imdb: string; file: OnDisk | null; /** Out, but only in cinemas. Whether Radarr looks for a copy already depends on a setting of each movie, so that says nothing. */ cinemas: boolean }
interface Raw { tmdbId?: number; imdbId?: string; status?: string; hasFile?: boolean; movieFile?: { path?: string; size?: number } }

let known = { from: '', movies: [] as Movie[], cinemas: new Set<number>() };
const list = recent(async () => {
	const from = connection('radarr')!.url;
	const movies = (await read<Raw[]>('radarr', '/movie', {}, 30_000)).flatMap((m): Movie[] => (m.tmdbId ? [{
		tmdb: m.tmdbId, imdb: /^tt\d+$/.test(m.imdbId ?? '') ? m.imdbId! : '', cinemas: m.status === 'inCinemas' && !m.hasFile,
		file: m.hasFile && m.movieFile?.path ? { path: m.movieFile.path, size: m.movieFile.size ?? 0 } : null
	}] : []));
	known = { from, movies, cinemas: new Set(movies.flatMap((m) => (m.cinemas ? [m.tmdb] : []))) };
}, () => 900);

/** False without a Radarr. What came from another one is forgotten. */
function ready(): boolean {
	const c = connection('radarr');
	if (c && known.from && known.from !== c.url) {
		list.forget();
		known = { from: '', movies: [], cinemas: new Set() };
	}
	return c !== null;
}

/** Goes by what is known now, so no page waits for it. */
export function onlyInCinemas(tmdb: number): boolean {
	if (!ready()) return false;
	void list.get();
	return known.cinemas.has(tmdb);
}

/** While Radarr is away, this is what it said last. Nothing when it has said nothing since the start. */
export async function moviesIn(): Promise<Movie[] | null> {
	if (!ready()) return [];
	await list.get();
	return !ready() ? [] : known.from ? known.movies : null;
}
