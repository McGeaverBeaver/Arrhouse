import type { SessionUser } from '#lib/types.ts';
import { finishedOf, historyReady, type Finished } from './history.js';
import { copiesOf, episodesOf } from './media.js';
import type { Title } from './seerr.js';

/**
 * Which titles one person has watched, for the filter that leaves them out of that same person's pages. Kept in memory
 * only, for each person by themselves, and the page doesn't say what was left out.
 */
const GOOD = 10 * 60_000;
/** After a failure nobody asks again for so long. */
const REST = 60_000;
/** How long one page may wait for all of it together. */
export const PATIENCE = 6000;
interface Kept<T> { until: number; value: Promise<T>; /** A page waited for it in vain, so the next ones don't. */ late?: boolean }
const kept = new Map<string, Kept<Finished>>();
let said = '';
/** Until when no more episodes are looked up, because nothing came back. */
let resting = 0;

/** Keeps an answer for a while, and a failure for a shorter one. */
function keep<T>(all: Map<string, Kept<T>>, key: string, value: Promise<T>, most: number): Kept<T> {
	const mine: Kept<T> = { until: Date.now() + GOOD, value };
	all.delete(key);
	all.set(key, mine);
	if (all.size > most) all.delete(all.keys().next().value!);
	value.catch(() => void (mine.until = Date.now() + REST));
	return mine;
}
const fresh = <T>(old: Kept<T> | undefined) => (old && Date.now() < old.until ? old : null);
/** The answer, if it is there by then. */
async function inTime<T>(k: Kept<T>, until: number): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	const wait = k.late ? 0 : Math.max(0, until - Date.now());
	const gone = new Promise<never>((_, no) => (timer = setTimeout(() => ((k.late = true), no(new Error('It took too long.'))), wait)));
	return Promise.race([k.value, gone]).finally(() => clearTimeout(timer));
}

const finished = (user: SessionUser) => fresh(kept.get(user.id)) ?? keep(kept, user.id, finishedOf(user), 50);
/** New episodes are seldom there within minutes. */
const episodes = new Map<string, Kept<string[]>>();
const there = (key: string) => fresh(episodes.get(key)) ?? (Date.now() < resting ? null : keep(episodes, key, episodesOf(key).then((list) => list.map((e) => `${e.season}x${e.number}`)), 500));

/** As "movie-1234". A movie to its end, and a show once every episode that is here was watched. When nobody can say by `until`, none were. */
export async function seenBy(user: SessionUser, sections: string[], titles: Title[], until: number): Promise<Set<string>> {
	const seen = new Set<string>();
	if (!historyReady() || !titles.length) return seen;
	try {
		const { whole, parts } = await inTime(finished(user), until);
		const shows: { id: string; keys: string[] }[] = [];
		if (!whole.size && !parts.size) return seen;
		for (const kind of ['movie', 'tv'] as const)
			for (const [id, keys] of copiesOf(kind === 'movie' ? 'movie' : 'show', new Set(titles.filter((t) => t.kind === kind).map((t) => t.id)), sections)) {
				if (keys.some((k) => whole.has(k))) seen.add(`${kind}-${id}`);
				else if (keys.some((k) => parts.has(k))) shows.push({ id: `${kind}-${id}`, keys });
			}
		const begun = shows.length > 0;
		let answers = 0;
		await Promise.all(Array.from({ length: 4 }, async () => {
			for (let s = shows.pop(); s; s = shows.pop()) {
				const done = new Set(s.keys.flatMap((k) => [...(parts.get(k) ?? [])]));
				const all = await Promise.all(s.keys.map(async (k) => {
					const one = there(k);
					if (!one) throw new Error('Not now.');
					return inTime(one, until);
				})).then((l) => (answers++, l.flat()), () => []);
				if (all.length && all.every((e) => done.has(e))) seen.add(s.id);
			}
		}));
		if (begun && !answers && Date.now() >= resting) resting = Date.now() + REST;
		said = '';
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (message !== said) console.error('What somebody watched could not be looked up:', message);
		said = message;
	}
	return seen;
}
