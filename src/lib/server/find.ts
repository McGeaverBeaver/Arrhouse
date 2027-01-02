import type { Facts, Found, Place, SessionUser, Suggestion, Who } from '#lib/types.ts';
import { shortOf } from '#lib/short.ts';
import { fameOf } from './known.js';
import { person, studio, worksOf } from './people.js';
import { askerFor, fromLibrary, fromTitle, type Asker } from './requests.js';
import { getItem, nearItems, search, sectionsFor, type Item } from './services/media.js';
import { genresOf, inLibrary, knowSeries, nearTitles, personOf, placeInSeries, series, searchAll, searchMore, searchStudios, seerrReady, studioOf, tmdbId, type Hit, type Title } from './services/seerr.js';
import { datedFirst } from '#lib/series.ts';
import { normalise } from './text.js';

const MOST = 20;
/** The library doesn't wait for a slow Seerr. */
const soon = <T>(list: Promise<T[]>): Promise<T[]> => Promise.race([list, new Promise<T[]>((go) => setTimeout(go, 400, []))]);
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
	/** Whoever else has exactly that name, such as an actor when a movie is called the same. */
	namesakes: Who[];
	/** Others whose name fits. */
	people: Who[];
	/** Which series the movies are in, also those from the library. */
	places: Record<string, Place>;
	/** The other movies of a series that has more than one here, which the search didn't find. */
	rest: Found[];
	/** Whether something is really called that, so nobody has to be asked what they meant. */
	fits: boolean;
	/** What the page can filter and sort by. */
	facts: Record<string, Facts>;
	/** Whether this person may ask for movies. */
	mayAsk: boolean;
}
const NOTHING: Outside = { titles: [], near: [], partial: [], failed: false, exact: null, namesakes: [], people: [], places: {}, rest: [], fits: false, facts: {}, mayAsk: false };

const toWho = (h: Hit, isStudio: boolean): Who => ({
	name: h.name, photo: h.photo, role: isStudio ? 'Studio' : `Known for ${h.known.slice(0, 2).join(' and ')}`,
	fame: isStudio ? '' : fameOf(h.id), href: `/${isStudio ? 'studio' : 'person'}/${h.id}`, ...(isStudio ? { studio: true } : {})
});

const factsOf = (i: Item): Facts => ({ genres: i.genres.split('|').filter(Boolean), date: String(i.year ?? ''), language: '', score: 0 });
const LANGUAGE = new Intl.DisplayNames(['en'], { type: 'language' });
async function genreNames(): Promise<Map<number, string>> {
	const lists = await Promise.all((['movie', 'tv'] as const).map((k) => genresOf(k).catch(() => [])));
	return new Map(lists.flat().map((g) => [g.id, g.name]));
}
const factsAt = (t: Title, names: Map<number, string>): Facts => ({ genres: t.genres.flatMap((g) => names.get(g) ?? []), date: t.date, language: t.language ? (LANGUAGE.of(t.language) ?? '') : '', score: t.rating });

/** Someone's own titles, the ones that are ready first. */
async function theirs(user: SessionUser, asker: Asker, sections: string[], who: Who, most: number): Promise<{ who: Who; titles: Found[]; did?: Map<string, { roles: string[] }> }> {
	const id = Number(who.href.split('/').at(-1));
	if (most > THEIRS && !who.studio) {
		const all = await worksOf(asker, sections, id).catch(() => null);
		const words = ({ card }: { card: Found }) => `${card.meta.split(' · ').slice(0, 2).join(' · ')} · ${card.job || `with ${who.name}`}`;
		return { who: { ...who, role: all?.line ?? who.role }, titles: all?.works.map((w) => ({ ...w.card, meta: words(w) })) ?? [], did: new Map(all?.works.map((w) => [w.card.key, w])) };
	}
	const about = await (who.studio ? studio(user, asker, sections, 'movie', id) : person(user, asker, sections, id)).catch(() => null);
	if (!about) return { who, titles: [] };
	const ready = about.ready.slice(0, most).flatMap((c) => getItem(c.key, sections) ?? []).map(fromLibrary);
	const titles = [...ready, ...about.popular].slice(0, most).map((t) => ({ ...t, meta: `${t.meta.split(' · ').slice(0, 2).join(' · ')} · ${who.studio || about.by.has(t.key) ? 'by' : 'with'} ${who.name}` }));
	return { who: { ...who, role: about.line }, titles };
}

/**
 * What matches, in the library and outside it. What only comes close is kept apart as `near`.
 * Titles from outside arrive later, because the library answers much quicker.
 */
export async function find(user: SessionUser, q: string, few = false, wait = 6000, only = 0) {
	const { sections, matched } = await sectionsFor(user);
	const found = only ? [] : search(q, sections);
	const near = only || found.length ? [] : nearItems(q, sections, GUESSES);
	const here = new Set([...found, ...near].map((i) => i.key));
	const numbers = new Map(found.flatMap((i) => { const id = i.type === 'movie' && tmdbId(i.guids); return id ? [[i.key, id] as const] : []; }));
	const placed = (numbers: Map<string, number>) => Object.fromEntries([...numbers].flatMap(([key, id]) => { const place = placeInSeries(id); return place ? [[key, place]] : []; }));

	async function outside(): Promise<Outside> {
		if ((q.length < 2 && !only) || !seerrReady()) return NOTHING;
		try {
			const alone = only ? await personOf(only) : null;
			const [{ titles: list, people }, studios, asker] = await Promise.all([alone ? { titles: [], people: [] } : few ? searchAll(q) : searchMore(q), !only && q.length > 2 ? searchStudios(q).catch(() => []) : [], askerFor(user)]);
			const partial: string[] = [];
			const fresh = (titles: typeof list) => titles.flatMap((t) => {
				const item = inLibrary(t.kind, t.id, sections);
				if (item && t.kind === 'tv' && t.media?.status === 4) partial.push(item.key);
				return item && here.has(item.key) ? [] : [fromTitle(t, asker, sections)];
			});
			const who = [...people.slice(0, PEOPLE).map((p) => toWho(p, false)), ...studios.slice(0, STUDIOS).map((s) => toWho(s, true))];
			// A title by that name is what most people mean.
			const [name, isName] = [normalise(q), (n: string) => normalise(n) === normalise(q)];
			const known = new Map(list.map((t) => [`${t.kind}-${t.id}`, t.popularity]));
			const same = [
				...found.filter((i) => isName(i.title)).map((i) => known.get(`${i.type === 'movie' ? 'movie' : 'tv'}-${tmdbId(i.guids)}`) ?? Infinity),
				...list.filter((t) => isName(t.title)).map((t) => t.popularity)
			];
			const called = name ? who.filter((w) => isName(w.name)) : [];
			// Unless hardly anybody looks for that title, and many do for the person.
			const star = people.find((p) => isName(p.name))?.popularity ?? 0;
			const first: Who | undefined = alone ? { name: alone.name, photo: alone.photo, role: '', fame: '', href: `/person/${only}` } : !same.length ? called[0] : star > 2 * Math.max(...same) ? called.find((w) => !w.studio) : undefined;
			const { did, ...exact } = first ? await theirs(user, asker, sections, first, few ? THEIRS : 80) : { did: undefined, who: undefined, titles: [] };
			const own = new Set(exact.titles.map((t) => t.key));
			const titles = datedFirst(fresh(list)).filter((t) => !own.has(t.key)).slice(0, few ? MOST : 60);
			const there = new Set(titles.map((t) => t.key));
			// Seerr also brings what only looks a little like it.
			const fits = found.length > 0 || who.some((w) => ` ${normalise(w.name)}`.includes(` ${name}`)) || list.some((t) => ` ${normalise(t.title)}`.includes(` ${name}`));
			const guesses = first || fits || titles.length >= PLENTY ? [] : fresh(await nearTitles(q)).filter((t) => !there.has(t.key));
			const movies = new Map([...numbers, ...[...titles, ...(few ? [] : exact.titles)].flatMap((t) => {
				const item = /^movie-\d+$/.test(t.key) ? null : getItem(t.key, sections);
				const id = item ? item.type === 'movie' && tmdbId(item.guids) : Number(t.key.match(/^movie-(\d+)$/)?.[1]);
				return id ? [[t.key, id] as const] : [];
			})]);
			// Somebody's many movies may take a while, and what takes longer is known the next time.
			await knowSeries([...movies.values()], first ? Math.min(wait, 3000) : wait, few ? FEW : 80);
			const places = placed(movies);
			const rest: Found[] = [];
			const facts: Record<string, Facts> = {};
			if (!few) {
				const names = await genreNames();
				const id = Number(first?.href.split('/').at(-1));
				const credits = !first ? [] : first.studio ? (await studioOf('movie', id)).titles : (await personOf(id)).credits.map((c) => c.title);
				const learn = (t: Title, item = inLibrary(t.kind, t.id, sections)) => {
					const from = factsAt(t, names);
					const key = item?.key ?? `${t.kind}-${t.id}`;
					const work = did?.get(key);
					if (work) from.roles = work.roles;
					facts[key] = item ? { ...from, genres: [...new Set([...from.genres, ...factsOf(item).genres])] } : from;
				};
				for (const t of [...credits, ...list]) learn(t);
				const [shown, ids] = [new Set(movies.values()), Object.values(places).map((p) => p.id)];
				for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) {
					for (const t of (await series(id).catch(() => null))?.titles ?? []) {
						if (shown.has(t.id)) continue;
						const one = fromTitle(t, asker, sections);
						rest.push(one);
						places[one.key] = placeInSeries(t.id)!;
						learn(t);
					}
				}
			}
			// Only of what shows. The others may be in a library that isn't shared.
			const shows = new Set([...found, ...near, ...titles, ...exact.titles, ...rest].map((t) => t.key));
			for (const key of Object.keys(facts)) if (!shows.has(key)) delete facts[key];
			return { titles, near: guesses.slice(0, GUESSES), partial, failed: false, exact: exact.who ? { who: exact.who, titles: exact.titles } : null, namesakes: called.filter((w) => w !== first), people: who.filter((w) => w !== first && !called.includes(w)), places, rest, fits, facts, mayAsk: asker.may.movie };
		} catch {
			return { ...NOTHING, failed: true };
		}
	}
	// What is known already, so the list moves less once the rest is there.
	const known = placed(numbers);
	return { sections, matched, facts: few ? {} : Object.fromEntries(found.map((i) => [i.key, factsOf(i)])), genres: seerrReady() ? await soon(genresLike(q)) : [], results: found.map((i) => ({ ...fromLibrary(i), place: known[i.key] })), near: near.map(fromLibrary), outside };
}

// ---- Genres by name.

export interface GenreHit { name: string; /** What it is called when that isn't its name and the kind. */ title?: string; kind: 'movie' | 'tv'; href: string; exact: boolean }
/** What people type instead. */
const ALSO: Record<string, string> = { scifi: 'science fiction', 'sci fi': 'science fiction', cartoon: 'animation', cartoons: 'animation', kids: 'family', scary: 'horror', funny: 'comedy', comedies: 'comedy', documentaries: 'documentary', thrillers: 'thriller', westerns: 'western' };
async function genresLike(q: string): Promise<GenreHit[]> {
	const words = normalise(q).replace(/ (movies|movie|shows|show|series|films)$/, '');
	if (words.length < 3) return [];
	if (/^(rom ?coms?|romantic comed(y|ies))$/.test(words)) return [{ name: 'romcom', title: 'Romantic comedies', kind: 'movie', href: '/browse/popular?kind=movie&genre=10749&genre=35&mix=all', exact: true }];
	const wanted = [words, ...(ALSO[words] ? [ALSO[words]] : [])];
	const lists = await Promise.all((['movie', 'tv'] as const).map(async (kind) => (await genresOf(kind).catch(() => [])).map((g) => ({ ...g, kind }))));
	// "Sci-Fi & Fantasy" goes by both of its names.
	const fits = lists.flat().flatMap((g) => {
		const names = [normalise(g.name), ...g.name.split('&').map(normalise), ...(/^sci-fi/i.test(g.name) ? ['science fiction'] : [])];
		return names.some((n) => wanted.some((w) => n.startsWith(w))) ? [{ name: g.name, kind: g.kind, href: `/browse/popular?kind=${g.kind}&genre=${g.id}`, exact: wanted.some((w) => names.includes(w)) }] : [];
	});
	return fits.some((g) => g.exact) ? fits.filter((g) => g.exact) : fits.slice(0, 2);
}
export const genreTitle = (g: Pick<GenreHit, 'name' | 'kind' | 'title'>) => g.title ?? (g.kind === 'tv' ? `${g.name} shows` : / movie$/i.test(g.name) ? `${g.name}s` : `${g.name} movies`);

const FEW = 8;
const brief = (near: boolean) => (f: Found): Suggestion => ({ place: f.place, key: f.key, title: f.title, line: f.meta.split(' · ').slice(0, 2).join(' · '), poster: f.poster, href: f.href, state: f.status.state, status: shortOf(f.status), near });

const toSuggestion = (w: Who, top: boolean): Suggestion => ({ key: w.href.slice(1).replace('/', '-'), title: w.name, line: w.role, poster: w.photo, href: w.href, state: 'none', status: '', near: false, who: w.studio ? 'studio' : 'person', top });

/** What drops down under the search box. The library comes first, and `more` asks for the rest. */
export async function suggest(user: SessionUser, q: string, more: boolean): Promise<Suggestion[]> {
	const { results, near, outside, genres } = await find(user, q, true, 1500);
	const byGenre = genres.map((g): Suggestion => ({ key: `genre-${g.kind}-${g.name}`, title: genreTitle(g), line: 'Genre', poster: '', href: g.href, state: 'none', status: '', near: false, who: 'genre', top: g.exact }));
	if (!more) return [...byGenre, ...results.map(brief(false)), ...near.map(brief(true))].slice(0, FEW);
	const { exact, titles, namesakes, people, near: guesses, places, fits } = await outside();
	const placed = (s: Suggestion) => ({ ...s, place: places[s.key] });
	// What has exactly that name keeps its place, however many titles they have. What is here goes first.
	const named = exact ? [...results, ...titles].filter((t) => normalise(t.title) === normalise(q)).slice(0, 3) : [];
	const theirs = (exact?.titles ?? []).filter((t) => !named.some((n) => n.key === t.key)).slice(0, THEIRS - named.length);
	const top = exact ? [toSuggestion(exact.who, true), ...named.map((t) => ({ ...placed(brief(false)(t)), top: true })), ...theirs.map((t) => ({ ...brief(false)(t), line: t.meta, top: true }))] : [];
	const others = [...namesakes, ...people].slice(0, exact ? 1 : 2).map((w) => toSuggestion(w, false));
	return [...top, ...byGenre, ...results.map(brief(false)).slice(0, FEW).map(placed), ...titles.map(brief(false)).slice(0, FEW).map(placed), ...others, ...[...(fits || exact ? [] : near), ...guesses].map(brief(true)).slice(0, FEW)];
}
