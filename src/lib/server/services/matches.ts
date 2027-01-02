import type { Item } from './media.js';
import { moviesIn, type Movie } from './cinemas.js';

/**
 * Plex and Jellyfin can take a movie for another one, such as one with the same name from the same year. Radarr put the file
 * there, so it knows which movie it is. This puts the right numbers on the title in our own copy of the library, and changes
 * nothing on the server. The title stays in the library it is in, so whoever doesn't see that one still doesn't see it.
 */
export async function correct(items: Item[]): Promise<void> {
	const movies = await moviesIn();
	if (!movies.length) return;
	const byName = new Map<string, Movie[]>();
	for (const m of movies) if (m.file) byName.set(named(m.file.path), [...(byName.get(named(m.file.path)) ?? []), m]);
	for (const i of items) {
		if (i.type !== 'movie' || !i.files?.length) continue;
		const found = [...new Set(i.files.flatMap((f) => (byName.get(named(f.path)) ?? []).filter((m) => sameFile(f, m.file!))))];
		// Several movies can be one title on the server. When its own number is one of them, it is right.
		if (found.length !== 1 || i.guids.split(' ').includes(`tmdb://${found[0].tmdb}`)) continue;
		i.guids = [`tmdb://${found[0].tmdb}`, found[0].imdb && `imdb://${found[0].imdb}`].filter(Boolean).join(' ');
	}
}

export interface OnDisk { path: string; /** In bytes, 0 when it isn't said. */ size: number }
const parts = (path: string) => path.split(/[\\/]/).filter(Boolean);
const named = (path: string) => parts(path).at(-1) ?? '';
/** Both can see the same disk under another path, so that says little. The name together with the exact size does, or else with its folder. */
const sameFile = (a: OnDisk, b: OnDisk) => (a.size && b.size ? a.size === b.size : parts(a.path).length > 1 && parts(a.path).at(-2) === parts(b.path).at(-2));
