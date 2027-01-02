import { getSetting, setSetting } from '../db.js';
import type { Item } from './media.js';
import { moviesIn, type Movie } from './cinemas.js';

/**
 * Plex and Jellyfin can take a movie for another one, such as one with the same name from the same year. Radarr put the file
 * there, so it knows which movie it is. This puts the right numbers on the title in our own copy of the library, and changes
 * nothing on the server. The title stays in the library it is in, so whoever doesn't see that one still doesn't see it.
 */
export async function correct(items: Item[]): Promise<void> {
	const movies = await moviesIn();
	if (!movies) return again(items);
	const wrong: Corrected = {};
	const byName = new Map<string, Movie[]>();
	for (const m of movies) if (m.file) byName.set(named(m.file.path), [...(byName.get(named(m.file.path)) ?? []), m]);
	for (const i of items) {
		if (i.type !== 'movie' || !i.files?.length) continue;
		// The server can take several movies for copies of one title. So every file has to be of the same movie, or its own number may be right.
		const of = i.files.map((f) => (byName.get(named(f.path)) ?? []).filter((m) => sameFile(f, m.file!)));
		const movie = of[0][0];
		if (!movie || of.some((found) => found.length !== 1 || found[0].tmdb !== movie.tmdb) || i.guids.split(' ').includes(`tmdb://${movie.tmdb}`)) continue;
		const right = [`tmdb://${movie.tmdb}`, movie.imdb && `imdb://${movie.imdb}`].filter(Boolean).join(' ');
		wrong[i.key] = [i.guids, right];
		i.guids = right;
	}
	const now = Object.keys(wrong).length ? JSON.stringify(wrong) : '';
	if (now !== getSetting(KEPT)) setSetting(KEPT, now);
}

/** By the key of a title: the numbers the server gave it, and the right ones. */
type Corrected = Record<string, [from: string, to: string]>;
const KEPT = 'corrected';
/** After a restart while Radarr is away. Only for titles where the server still says the same as then. */
function again(items: Item[]) {
	const kept = JSON.parse(getSetting(KEPT) || '{}') as Corrected;
	for (const i of items) if (Object.hasOwn(kept, i.key) && kept[i.key][0] === i.guids) i.guids = kept[i.key][1];
}

export interface OnDisk { path: string; /** In bytes, 0 when it isn't said. */ size: number }
const parts = (path: string) => path.split(/[\\/]/).filter(Boolean);
const named = (path: string) => parts(path).at(-1) ?? '';
/** Both can see the same disk under another path, so that says little. The name together with the exact size does, or else with its folder. */
const sameFile = (a: OnDisk, b: OnDisk) => (a.size && b.size ? a.size === b.size : parts(a.path).length > 1 && parts(a.path).at(-2) === parts(b.path).at(-2));
