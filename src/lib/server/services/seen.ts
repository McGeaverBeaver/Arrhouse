import type { SessionUser } from '#lib/types.ts';
import { finishedOf, historyReady, type Finished } from './history.js';
import { ServiceError } from './http.js';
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
/** A question that nobody answered for so long means that the server itself is away. */
const SILENT = 3000;
interface Kept<T> { at: number; until: number; value: Promise<T>; /** A page waited for it in vain, so the next ones don't. */ late?: boolean }
const kept = new Map<string, Kept<Finished>>();
let said = '';
/** Until when no more episodes are looked up, because the server doesn't answer. That counts for everyone. */
let resting = 0;

/** Keeps an answer for a while, and a failure for a shorter one. */
function keep<T>(all: Map<string, Kept<T>>, key: string, value: Promise<T>, most: number): Kept<T> {
	const mine: Kept<T> = { at: Date.now(), until: Date.now() + GOOD, value };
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
/** Nothing new is asked once the time is over, so a slow server doesn't get everything at once. */
const there = (key: string, until: number) => fresh(episodes.get(key)) ?? (Date.now() < resting || Date.now() >= until ? null : keep(episodes, key, episodesOf(key).then((list) => list.map((e) => `${e.season}x${e.number}`)), 500));

/** As "movie-1234". A movie to its end, and a show once every episode that is here was watched. What nobody can say by `until` wasn't, and then it isn't `sure`. */
export async function seenBy(user: SessionUser, sections: string[], titles: Title[], until: number): Promise<{ seen: Set<string>; sure: boolean }> {
	const seen = new Set<string>();
	let sure = true;
	if (!historyReady() || !titles.length) return { seen, sure };
	try {
		const { whole, parts } = await inTime(finished(user), until);
		const shows: { id: string; keys: string[] }[] = [];
		if (!whole.size && !parts.size) return { seen, sure };
		for (const kind of ['movie', 'tv'] as const)
			for (const [id, keys] of copiesOf(kind === 'movie' ? 'movie' : 'show', new Set(titles.filter((t) => t.kind === kind).map((t) => t.id)), sections)) {
				if (keys.some((k) => whole.has(k))) seen.add(`${kind}-${id}`);
				else if (keys.some((k) => parts.has(k))) shows.push({ id: `${kind}-${id}`, keys });
			}
		let [answers, silent] = [0, 0];
		await Promise.all(Array.from({ length: 4 }, async () => {
			for (let s = shows.pop(); s; s = shows.pop()) {
				const done = new Set(s.keys.flatMap((k) => [...(parts.get(k) ?? [])]));
				const all: string[] = [];
				let known = true;
				for (const k of s.keys) {
					const one = there(k, until);
					try {
						if (!one) throw new Error('Not now.');
						all.push(...(await inTime(one, until)));
						answers++;
					} catch (error) {
						known = false;
						const status = error instanceof ServiceError ? error.status : 0;
						// A show that isn't there anymore is an answer too.
						if (status) answers++;
						else if (one && (error instanceof ServiceError ? error.cause !== undefined : Date.now() - one.at >= SILENT)) silent++;
						if (status !== 404) sure = false;
						break;
					}
				}
				if (known && all.length && all.every((e) => done.has(e))) seen.add(s.id);
			}
		}));
		if (silent && !answers && Date.now() >= resting) resting = Date.now() + REST;
		said = '';
	} catch (error) {
		sure = false;
		const message = error instanceof Error ? error.message : String(error);
		if (message !== said) console.error('What somebody watched could not be looked up:', message);
		said = message;
	}
	return { seen, sure };
}
