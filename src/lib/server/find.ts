import type { Found, SessionUser, Suggestion } from '#lib/types.ts';
import { SHORT } from '#lib/short.ts';
import { askerFor, fromLibrary, fromTitle } from './requests.js';
import { nearItems, search, sectionsFor } from './services/media.js';
import { inLibrary, nearTitles, searchTitles, seerrReady } from './services/seerr.js';

const MOST = 20;
const GUESSES = 6;
/** With this many titles that do match, nobody needs to be asked what they meant. */
const PLENTY = 5;

export interface Outside { titles: Found[]; near: Found[]; partial: string[]; failed: boolean }

/**
 * What matches, in the library and outside it. What only comes close is kept apart as `near`.
 * Titles from outside arrive later, because the library answers much quicker.
 */
export async function find(user: SessionUser, q: string) {
	const { sections, matched } = await sectionsFor(user);
	const found = search(q, sections);
	const near = found.length ? [] : nearItems(q, sections, GUESSES);
	const here = new Set([...found, ...near].map((i) => i.key));

	async function outside(): Promise<Outside> {
		if (q.length < 2 || !seerrReady()) return { titles: [], near: [], partial: [], failed: false };
		try {
			const [list, asker] = await Promise.all([searchTitles(q), askerFor(user)]);
			const partial: string[] = [];
			const fresh = (titles: typeof list) => titles.flatMap((t) => {
				const item = inLibrary(t.kind, t.id, sections);
				if (item && t.kind === 'tv' && t.media?.status === 4) partial.push(item.key);
				return item && here.has(item.key) ? [] : [fromTitle(t, asker, sections)];
			});
			const titles = fresh(list).slice(0, MOST);
			const known = new Set(titles.map((t) => t.key));
			const guesses = found.length || titles.length >= PLENTY ? [] : fresh(await nearTitles(q)).filter((t) => !known.has(t.key));
			return { titles, near: guesses.slice(0, GUESSES), partial, failed: false };
		} catch {
			return { titles: [], near: [], partial: [], failed: true };
		}
	}
	return { sections, matched, results: found.map(fromLibrary), near: near.map(fromLibrary), outside };
}

const FEW = 8;
const brief = (near: boolean) => (f: Found): Suggestion => ({ key: f.key, title: f.title, line: f.meta.split(' · ').slice(0, 2).join(' · '), poster: f.poster, href: f.href, state: f.status.state, status: SHORT[f.status.state] ?? '', near });

/** What drops down under the search box. The library comes first, and `more` asks for the rest. */
export async function suggest(user: SessionUser, q: string, more: boolean): Promise<Suggestion[]> {
	const { results, near, outside } = await find(user, q);
	if (!more) return [...results.map(brief(false)), ...near.map(brief(true))].slice(0, FEW);
	const rest = await outside();
	return [...rest.titles.map(brief(false)), ...rest.near.map(brief(true))].slice(0, FEW);
}
