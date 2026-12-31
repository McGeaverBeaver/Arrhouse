import type { Found, SessionUser, Suggestion, Who } from '#lib/types.ts';
import { SHORT } from '#lib/short.ts';
import { fameOf } from './known.js';
import { person, studio } from './people.js';
import { askerFor, fromLibrary, fromTitle, type Asker } from './requests.js';
import { getItem, nearItems, search, sectionsFor } from './services/media.js';
import { inLibrary, nearTitles, searchAll, searchStudios, seerrReady, type Hit } from './services/seerr.js';
import { normalise } from './text.js';

const MOST = 20;
const GUESSES = 6;
/** With this many titles that do match, nobody needs to be asked what they meant. */
const PLENTY = 5;

const PEOPLE = 6;
const STUDIOS = 3;
/** Of somebody whose whole name was typed. */
const THEIRS = 6;

export interface Outside {
	titles: Found[]; near: Found[]; partial: string[]; failed: boolean;
	/** The person or studio with exactly that name, and some of their titles. */
	exact: { who: Who; titles: Found[] } | null;
	/** Others whose name fits. */
	people: Who[];
}
const NOTHING: Outside = { titles: [], near: [], partial: [], failed: false, exact: null, people: [] };

const toWho = (h: Hit, isStudio: boolean): Who => ({
	name: h.name, photo: h.photo, role: isStudio ? 'Studio' : `Known for ${h.known.slice(0, 2).join(' and ')}`,
	fame: isStudio ? '' : fameOf(h.id), href: `/${isStudio ? 'studio' : 'person'}/${h.id}`, ...(isStudio ? { studio: true } : {})
});

/** Someone's own titles, the ones that are ready first. */
async function theirs(user: SessionUser, asker: Asker, sections: string[], who: Who): Promise<Outside['exact']> {
	const id = Number(who.href.split('/').at(-1));
	const about = await (who.studio ? studio(user, asker, sections, 'movie', id) : person(user, asker, sections, id)).catch(() => null);
	if (!about) return { who, titles: [] };
	const ready = about.ready.slice(0, THEIRS).flatMap((c) => getItem(c.key, sections) ?? []).map(fromLibrary);
	const titles = [...ready, ...about.popular].slice(0, THEIRS).map((t) => ({ ...t, meta: `${t.meta.split(' · ').slice(0, 2).join(' · ')} · ${who.studio || about.by.has(t.key) ? 'by' : 'with'} ${who.name}` }));
	return { who: { ...who, role: about.line }, titles };
}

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
		if (q.length < 2 || !seerrReady()) return NOTHING;
		try {
			const [{ titles: list, people }, studios, asker] = await Promise.all([searchAll(q), q.length > 2 ? searchStudios(q).catch(() => []) : [], askerFor(user)]);
			const partial: string[] = [];
			const fresh = (titles: typeof list) => titles.flatMap((t) => {
				const item = inLibrary(t.kind, t.id, sections);
				if (item && t.kind === 'tv' && t.media?.status === 4) partial.push(item.key);
				return item && here.has(item.key) ? [] : [fromTitle(t, asker, sections)];
			});
			const who = [...people.slice(0, PEOPLE).map((p) => toWho(p, false)), ...studios.slice(0, STUDIOS).map((s) => toWho(s, true))];
			// A title by that name is what most people mean.
			const [name, isName] = [normalise(q), (n: string) => normalise(n) === normalise(q)];
			const first = name && ![...found, ...list].some((t) => isName(t.title)) ? who.find((w) => isName(w.name)) : undefined;
			const exact = first ? await theirs(user, asker, sections, first) : null;
			const own = new Set(exact?.titles.map((t) => t.key));
			const titles = fresh(list).filter((t) => !own.has(t.key)).slice(0, MOST);
			const known = new Set(titles.map((t) => t.key));
			const guesses = exact || found.length || titles.length >= PLENTY ? [] : fresh(await nearTitles(q)).filter((t) => !known.has(t.key));
			return { titles, near: guesses.slice(0, GUESSES), partial, failed: false, exact, people: who.filter((w) => w !== first) };
		} catch {
			return { ...NOTHING, failed: true };
		}
	}
	return { sections, matched, results: found.map(fromLibrary), near: near.map(fromLibrary), outside };
}

const FEW = 8;
const brief = (near: boolean) => (f: Found): Suggestion => ({ key: f.key, title: f.title, line: f.meta.split(' · ').slice(0, 2).join(' · '), poster: f.poster, href: f.href, state: f.status.state, status: SHORT[f.status.state] ?? '', near });

const toSuggestion = (w: Who, top: boolean): Suggestion => ({ key: w.href.slice(1).replace('/', '-'), title: w.name, line: w.role, poster: w.photo, href: w.href, state: 'none', status: '', near: false, who: w.studio ? 'studio' : 'person', top });

/** What drops down under the search box. The library comes first, and `more` asks for the rest. */
export async function suggest(user: SessionUser, q: string, more: boolean): Promise<Suggestion[]> {
	const { results, near, outside } = await find(user, q);
	if (!more) return [...results.map(brief(false)), ...near.map(brief(true))].slice(0, FEW);
	const { exact, titles, people, near: guesses } = await outside();
	const top = exact ? [toSuggestion(exact.who, true), ...exact.titles.map((t) => ({ ...brief(false)(t), line: t.meta, top: true }))] : [];
	const others = people.slice(0, exact ? 1 : 2).map((w) => toSuggestion(w, false));
	return [...top, ...titles.map(brief(false)).slice(0, FEW), ...others, ...guesses.map(brief(true)).slice(0, FEW)];
}
