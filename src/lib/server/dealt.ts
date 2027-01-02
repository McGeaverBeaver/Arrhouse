import { db } from './db.js';

/** Movies that no followed series brings anymore: what was ever in Radarr, and what somebody deleted, whether its series is followed or not. */
export const isDealt = (movie: number) => db.prepare('SELECT 1 FROM followed_movies WHERE movie = ?').get(movie) !== undefined;
export const dealtWith = (movie: number) => void db.prepare('INSERT OR IGNORE INTO followed_movies (movie) VALUES (?)').run(movie);
const allDealt = () => new Set((db.prepare('SELECT movie FROM followed_movies').all() as { movie: number }[]).map((r) => r.movie));

/** Each time Radarr's list is read, for whatever reason. Once a movie is gone from it, nobody knows anymore that it was there. */
export function noteThere(list: unknown) {
	if (!Array.isArray(list)) return;
	const numbers = list.map((m: { tmdbId?: unknown } | null) => m?.tmdbId).filter((n): n is number => Number.isSafeInteger(n) && (n as number) > 0);
	if (!numbers.length) return;
	const known = allDealt();
	const missing = numbers.filter((n) => !known.has(n));
	if (missing.length) db.prepare('INSERT OR IGNORE INTO followed_movies (movie) SELECT value FROM json_each(?)').run(JSON.stringify(missing));
}
