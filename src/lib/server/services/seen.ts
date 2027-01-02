import type { SessionUser } from '#lib/types.ts';
import { finishedOf, historyReady, type Finished } from './history.js';
import { copiesOf, episodesOf } from './media.js';
import type { Title } from './seerr.js';

/**
 * Which titles one person has watched, for the filter that leaves them out of that same person's pages. Kept in memory
 * only, for each person by themselves, and the page doesn't say what was left out.
 */
const GOOD = 10 * 60_000;
const kept = new Map<string, { at: number; value: Promise<Finished> }>();
let said = '';

function finished(user: SessionUser): Promise<Finished> {
	const old = kept.get(user.id);
	if (old && Date.now() - old.at < GOOD) return old.value;
	const value = finishedOf(user);
	kept.delete(user.id);
	kept.set(user.id, { at: Date.now(), value });
	if (kept.size > 50) kept.delete(kept.keys().next().value!);
	value.catch(() => kept.get(user.id)?.value === value && kept.delete(user.id));
	return value;
}
/** New episodes are seldom there within minutes. */
const episodes = new Map<string, { at: number; value: Promise<string[]> }>();
function there(key: string): Promise<string[]> {
	const old = episodes.get(key);
	if (old && Date.now() - old.at < GOOD) return old.value;
	const value = episodesOf(key).then((list) => list.map((e) => `${e.season}x${e.number}`));
	episodes.set(key, { at: Date.now(), value });
	if (episodes.size > 500) episodes.delete(episodes.keys().next().value!);
	value.catch(() => episodes.get(key)?.value === value && episodes.delete(key));
	return value;
}

/** As "movie-1234". A movie to its end, and a show once every episode that is here was watched. When nobody can say, none were. */
export async function seenBy(user: SessionUser, sections: string[], titles: Title[]): Promise<Set<string>> {
	const seen = new Set<string>();
	if (!historyReady() || !titles.length) return seen;
	try {
		const { whole, parts } = await finished(user);
		const shows: { id: string; keys: string[] }[] = [];
		if (!whole.size && !parts.size) return seen;
		for (const kind of ['movie', 'tv'] as const)
			for (const [id, keys] of copiesOf(kind === 'movie' ? 'movie' : 'show', new Set(titles.filter((t) => t.kind === kind).map((t) => t.id)), sections)) {
				if (keys.some((k) => whole.has(k))) seen.add(`${kind}-${id}`);
				else if (keys.some((k) => parts.has(k))) shows.push({ id: `${kind}-${id}`, keys });
			}
		await Promise.all(Array.from({ length: 4 }, async () => {
			for (let s = shows.pop(); s; s = shows.pop()) {
				const done = new Set(s.keys.flatMap((k) => [...(parts.get(k) ?? [])]));
				const all = await Promise.all(s.keys.map(there)).then((l) => l.flat(), () => []);
				if (all.length && all.every((e) => done.has(e))) seen.add(s.id);
			}
		}));
		said = '';
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (message !== said) console.error('What somebody watched could not be looked up:', message);
		said = message;
	}
	return seen;
}
