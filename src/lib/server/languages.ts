import type { SessionUser } from '#lib/types.ts';
import { db } from './db.js';
import { own, type Asker } from './requests.js';
import { popularHere, watchedBy } from './services/history.js';
import { getItem, newest, sectionsFor, type Item } from './services/media.js';
import { FAILURES, gently, languageOf, resting, titleDetails, tmdbId, type Kind } from './services/seerr.js';

/**
 * Which languages somebody watches, by the language each title was made in. That is what TMDB says about a suggestion
 * too, so the two can be compared. Only their own watching counts, never that of others on the same server.
 */

export interface Known { kind: Kind; id: number }
export const knownAs = (item: Item | undefined): Known[] => {
	const id = item ? tmdbId(item.guids) : null;
	return id === null ? [] : [{ kind: item!.type === 'movie' ? 'movie' : 'tv', id }];
};

/** With fewer titles than this, it isn't clear yet what somebody watches. */
const FEW = 3;
const MOST = 30;
const LATELY = 182 * 86_400_000;
const HOUR = 3_600_000;

const nameOf = (t: Known) => `${t.kind}-${t.id}`;
const kept = (t: Known) => (db.prepare('SELECT language FROM languages WHERE title = ?').get(nameOf(t)) as { language: string } | undefined)?.language;
async function ask(t: Known): Promise<string> {
	const found = languageOf(await gently('languages', () => titleDetails(t.kind, t.id)));
	if (found) db.prepare('INSERT OR REPLACE INTO languages (title, language) VALUES (?, ?)').run(nameOf(t), found);
	return found;
}

/** Some titles are gone from TMDB and always fail. They are passed over for an hour, so they don't hold up the rest. */
const failed = new Map<string, number>();
export const forgetFailures = () => failed.clear();

/** How many of these titles were made in each language, most first. A few are asked for at a time. */
async function count(titles: Known[]): Promise<{ tally: Map<string, number>; /** False when some couldn't be asked. */ whole: boolean }> {
	const tally = new Map<string, number>();
	const add = (found: string) => void (found && tally.set(found, (tally.get(found) ?? 0) + 1));
	const waiting = titles.filter((t) => {
		const found = kept(t);
		if (found) add(found);
		return !found && (failed.get(nameOf(t)) ?? 0) < Date.now();
	});
	let problem: unknown;
	await Promise.all(Array.from({ length: FAILURES }, async () => {
		while (waiting.length && !resting('languages')) {
			const t = waiting.shift()!;
			try {
				add(await ask(t));
			} catch (error) {
				failed.set(nameOf(t), Date.now() + HOUR);
				problem = error;
			}
		}
	}));
	const missing = titles.some((t) => (failed.get(nameOf(t)) ?? 0) > Date.now());
	if (waiting.length || (missing && !tally.size)) throw problem ?? new Error('No title could be asked for.');
	return { tally: new Map([...tally].sort(([, a], [, b]) => b - a)), whole: !missing };
}

/** The one language most of the library is in, going by what is popular and new. Never a second one, because that could be somebody else's. */
export async function mainLanguage(sections: string[]): Promise<string> {
	const some = [...popularHere(sections, 10), ...newest('movie', sections, 10), ...newest('show', sections, 10)];
	const titles = new Map(some.flatMap(knownAs).map((t) => [`${t.kind}-${t.id}`, t]));
	return [...(await count([...titles.values()])).tally.keys()][0] ?? '';
}

export interface Taste { watched: Awaited<ReturnType<typeof watchedBy>>; /** What to suggest, and how much of each. */ languages: Map<string, number>; /** False while there is nothing to go by, such as before the library is read. */ sure: boolean; /** False when some titles couldn't be asked for. */ whole: boolean }

/** One odd title doesn't bring in a language: it takes two, and a tenth of what they watched. */
export async function tasteOf(user: SessionUser, asker: Asker): Promise<Taste> {
	const { sections } = await sectionsFor(user);
	const watched = await watchedBy(user);
	const since = Date.now() - LATELY;
	const lately = watched.flatMap((w) => knownAs(getItem(w.key, sections)).map((t) => ({ ...t, at: w.at }))).filter((t, i) => i < FEW || t.at > since).slice(0, MOST);
	// What they asked for says something too, and is all there is without a history.
	const titles = lately.length < FEW ? [...lately, ...own(asker).toSorted((a, b) => b.id - a.id).slice(0, 10).map((r) => ({ kind: r.type, id: r.media.tmdbId }))] : lately;
	const { tally, whole } = await count([...new Map(titles.map((t) => [`${t.kind}-${t.id}`, t])).values()]);
	const all = [...tally.values()].reduce((n, v) => n + v, 0);
	let sure = true;
	const languages = new Map([...tally].filter(([, n]) => n > 1 && n >= all / 10));
	if (all < FEW || !languages.size) {
		const main = await mainLanguage(sections);
		sure = main !== '' || languages.size > 0;
		languages.set(main || 'en', languages.get(main) ?? 1);
	}
	return { watched, languages, sure, whole };
}
