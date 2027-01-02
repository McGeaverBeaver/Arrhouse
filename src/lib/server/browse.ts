import type { Found, Run, SessionUser } from '#lib/types.ts';
import { AGES, KINDS, LIMITS, setBehind, STATES, written, type BrowseFilters, type BrowseKind, type Limit, type Named, type Option } from '#lib/browse.ts';
import { SECTIONS, type PagedRow } from '#lib/home.ts';
import { allForYou, allPopular, spokenBy } from './foryou.js';
import { fromLibrary, fromTitle, runFor, type Asker } from './requests.js';
import { popularHere } from './services/history.js';
import { allMovies, findNumbers, newEpisodes, type Item } from './services/media.js';
import { discover, discoverSoon, genresOf, homeCountry, knowRuns, lookingUp, searchTitles, seerrReady, tmdbId, newKept, type Kind, type Title } from './services/seerr.js';
import { runOf } from './services/running.js';
import { runOfItem } from './services/seasons.js';
import { normalise, plural } from './text.js';

/**
 * The pages behind the rows of Home. "Popular right now" goes on with everything Seerr can find, so it has all of
 * Seerr's filters. The other rows are lists of our own, and get only the filters that work on those.
 */

const PAGE = 40;
/** TMDB hands out twenty at a time, and nothing after page 500. */
const THEIRS = 20;
const LAST = 500;
/** So many of theirs are looked through for what the row has already. */
const HEAD = 4;

const ORDER = {
	popular: { '': 'Most popular', new: 'Newest first', old: 'Oldest first', score: 'Highest rated', title: 'By title' },
	forYou: { '': 'Best match', new: 'Newest first', score: 'Highest rated', title: 'By title' },
	watched: { '': 'Most watched', new: 'Newest first', title: 'By title' },
	movies: { '': 'Added last', new: 'Newest first', title: 'By title' },
	episodes: { '': 'Added last', title: 'By title' }
} satisfies Record<PagedRow, Record<string, string>>;

// ---- Reading the address.

const DAY = /^(19|20)\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** "1234-heist": the name is only for the page. */
function named(value: string): Named[] {
	const m = value.match(/^([1-9]\d{0,8})-(.{1,60})$/);
	return m ? [{ id: Number(m[1]), name: m[2] }] : [];
}
/** In production, which counts as running, as on the marks. */
const MAKING = '2';
const RUNS: Record<Run, string> = { running: '0', ended: '3', cancelled: '4' };
/** Only these have a mark. */
const MARKS = STATES.filter((o) => Object.values(RUNS).includes(o.value));
export function readBrowse(url: URL, row: PagedRow): BrowseFilters {
	const all = (name: string) => [...new Set(url.searchParams.getAll(name).map((v) => v.trim().slice(0, 100)))].filter(Boolean).slice(0, 60);
	const one = (name: string) => all(name)[0] ?? '';
	const day = (name: string) => (DAY.test(one(name)) && !Number.isNaN(Date.parse(one(name))) ? one(name) : '');
	const between = (name: Limit): [number, number] => {
		const [low, high] = LIMITS[name];
		const m = one(name).match(/^(\d{1,4})-(\d{1,4})$/);
		const [a, b] = m ? [Number(m[1]), Number(m[2])] : [low, high];
		return a <= b && a >= low && b <= high ? [a, b] : [low, high];
	};
	const kinds: BrowseKind[] = row === 'popular' ? ['movie', 'tv'] : row === 'movies' ? ['movie'] : row === 'episodes' ? ['tv'] : ['all', 'movie', 'tv'];
	const kind = kinds.find((k) => k === one('kind')) ?? kinds[0];
	const words = (name: string) => [...new Map(all(name).flatMap(named).map((w) => [w.id, w])).values()].slice(0, 10);
	const [movie, theirs] = [kind === 'movie', row === 'popular'];
	return {
		kind, q: one('q'), genre: theirs ? all('genre').filter((g) => /^\d{1,6}$/.test(g)) : all('genre'), year: all('year').filter((y) => /^(19|20)\d\ds?$/.test(y)),
		sort: Object.hasOwn(ORDER[row], one('sort')) ? one('sort') : '', page: Math.min(LAST, Math.max(1, Math.trunc(Number(one('page'))) || 1)),
		where: theirs && one('where') === 'not' ? 'not' : '',
		from: theirs ? day('from') : '', to: theirs ? day('to') : '',
		service: theirs ? all('service').filter((s) => /^[1-9]\d{0,5}$/.test(s)).map(Number) : [], country: theirs && /^[A-Z]{2}$/.test(one('country')) ? one('country') : '',
		studio: theirs && movie ? (named(one('studio'))[0] ?? null) : null, with: theirs ? words('with') : [], without: theirs ? words('without') : [],
		language: theirs && /^(all|[a-z]{2})$/.test(one('language')) ? one('language') : '',
		// TMDB says nothing about ages for lists of shows, and nothing about where a movie stands.
		age: theirs && movie ? all('age').filter((a) => AGES.includes(a)) : [], state: movie ? [] : [...new Set(all('state').map((s) => (s === MAKING ? '0' : s)))].filter((s) => (theirs ? STATES : MARKS).some((o) => o.value === s)),
		length: theirs ? between('length') : [...LIMITS.length], score: theirs ? between('score') : [...LIMITS.score], votes: theirs ? between('votes') : [...LIMITS.votes]
	};
}

// ---- Everything Seerr can find.

const MONTHS = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(date.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' }) });
/** The date under a title, as long as it isn't out. */
const dated = (titles: Title[], items: Found[]) => items.map((c, i) => (titles[i].date > today() ? { ...c, note: MONTHS(titles[i].date), meta: `${c.meta.split(' · ')[0]} · ${MONTHS(titles[i].date)}` } : c));
const tomorrow = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).toLocaleDateString('en-CA'); };
export const soonPage = (kind: Kind) => `kind=${kind}&from=${tomorrow()}`;
/** What most people are waiting for, by date. */
export async function comingOut(kind: Kind, user: SessionUser, asker: Asker, sections: string[], most: number): Promise<Found[]> {
	const titles = await discoverSoon(kind, toSeerr(kind, readQuery(soonPage(kind), 'popular'), await spokenBy(user, asker), ''));
	const first = titles.filter((t) => t.date > today()).slice(0, most).sort((a, b) => a.date.localeCompare(b.date));
	return dated(first, toFound(first, asker, sections));
}

const SORTS: Record<string, [movie: string, tv: string]> = {
	'': ['popularity.desc', 'popularity.desc'], new: ['primary_release_date.desc', 'first_air_date.desc'], old: ['primary_release_date.asc', 'first_air_date.asc'],
	score: ['vote_average.desc', 'vote_average.desc'], title: ['original_title.asc', 'original_name.asc']
};
const today = () => new Date().toLocaleDateString('en-CA');

function toSeerr(kind: Kind, f: BrowseFilters, languages: string[], country: string): Record<string, string> {
	const q: Record<string, string> = { sortBy: SORTS[f.sort][kind === 'tv' ? 1 : 0] };
	const set = (name: string, value: string | number) => void (value !== '' && (q[name] = String(value)));
	set('genre', f.genre.join('|'));
	// A year and a date both count.
	const [first, last] = f.year[0]?.endsWith('s') ? [f.year[0].slice(0, 4), f.year[0].slice(0, 3) + 9] : [f.year[0], f.year[0]];
	const from = [f.from, first ? `${first}-01-01` : ''].sort().at(-1)!;
	const ends = [f.to, last ? `${last}-12-31` : ''].filter(Boolean).sort();
	const to = ends[0] ?? (f.sort === 'new' && !from ? today() : '');
	set(kind === 'tv' ? 'firstAirDateGte' : 'primaryReleaseDateGte', from);
	set(kind === 'tv' ? 'firstAirDateLte' : 'primaryReleaseDateLte', to);
	if (f.service.length) Object.assign(q, { watchProviders: f.service.join('|'), watchRegion: country });
	if (f.studio) set('studio', f.studio.id);
	set('keywords', f.with.map((k) => k.id).join(','));
	set('excludeKeywords', f.without.map((k) => k.id).join(','));
	// Without this Seerr would use the language that is set there.
	set('language', f.language || languages.join('|') || 'all');
	if (f.age.length) Object.assign(q, { certification: f.age.join('|'), certificationCountry: 'US' });
	set('status', f.state.flatMap((s) => (s === '0' ? [s, MAKING] : [s])).join('|'));
	const range = (name: Limit, theirs: string) => {
		if (f[name][0] !== LIMITS[name][0]) set(`${theirs}Gte`, f[name][0]);
		if (f[name][1] !== LIMITS[name][1]) set(`${theirs}Lte`, f[name][1]);
	};
	range('length', 'withRuntime');
	range('score', 'voteAverage');
	range('votes', 'voteCount');
	// One person's ten out of ten would come first, and what nobody has heard of. Votes that somebody chose go before this.
	const enough = { new: 5, old: 5, title: 5, score: 200 }[f.sort];
	if (enough && !q.voteCountGte && !q.voteCountLte) set('voteCountGte', enough);
	return q;
}

/** Many at once, so the library is only looked through once. */
function toFound(titles: Title[], asker: Asker, sections: string[]): Found[] {
	const own = new Map((['movie', 'tv'] as const).map((kind) => [kind, findNumbers(kind === 'tv' ? 'show' : 'movie', new Set(titles.filter((t) => t.kind === kind).map((t) => t.id)), sections)]));
	return titles.map((t) => fromTitle(t, asker, sections, own.get(t.kind)!.get(t.id) ?? null));
}

const filtered = (f: BrowseFilters) => setBehind(f) + (f.where ? 1 : 0) + [f.genre, f.year, f.service, f.state].filter((x) => x.length).length;

/** Whoever can't watch it all sees that there is something, so it counts as in the library. What was only asked for doesn't. */
const isNew = (c: Found) => !['ready', 'partial', 'elsewhere'].includes(c.status.state) && !c.play;
/** Seerr can't leave out what is here, so its lists are gone through until there are enough. */
const DEEP = 40;
/** There can be many rows on Home. */
const ROW_DEEP = 12;
async function notHere(get: (page: number) => Promise<{ titles: Title[]; total: number }>, enough: number, asker: Asker, sections: string[], deep = DEEP): Promise<{ found: { t: Title; c: Found }[]; all: boolean; failed: boolean }> {
	const found = new Map<string, { t: Title; c: Found }>();
	let failed = false;
	for (let at = 1; at <= deep; at += 3) {
		const got = await Promise.all([at, at + 1, at + 2].map((page) => (page === at ? get(page) : get(page).catch(() => ((failed = true), { titles: [], total: 0 })))));
		const titles = got.flatMap((g) => g.titles);
		toFound(titles, asker, sections).forEach((c, i) => isNew(c) && found.set(`${titles[i].kind}-${titles[i].id}`, { t: titles[i], c }));
		// A page that failed isn't the end of the list.
		if ((at + 2) * THEIRS >= got[0].total) return { found: [...found.values()], all: !failed, failed };
		if (found.size > enough) break;
	}
	return { found: [...found.values()], all: false, failed };
}

async function popular(user: SessionUser, asker: Asker, f: BrowseFilters): Promise<{ titles: Title[]; total: number; page: number }> {
	const kind: Kind = f.kind === 'tv' ? 'tv' : 'movie';
	const plain = !filtered(f) && !f.sort;
	const [row, languages, country] = await Promise.all([plain ? allPopular(user, asker).catch(() => []) : [], f.language ? [] : spokenBy(user, asker), f.country || (f.service.length ? homeCountry() : '')]);
	const query = toSeerr(kind, f, languages, country);
	const get = (page: number) => discover(kind, query, page);
	const one = await get(1);
	const most = Math.min(one.total, LAST * THEIRS);
	// It begins with the row on Home. Much of that is popular everywhere, so what comes next is put together without it first.
	const first = row.filter((t) => t.kind === kind);
	const pages = first.length ? Math.min(HEAD, Math.ceil(most / THEIRS)) : 0;
	const next = await Promise.all(Array.from({ length: pages }, (_, i) => (i ? get(i + 1) : one)));
	const lead = [...new Map([...first, ...next.flatMap((n) => n.titles)].map((t) => [t.id, t])).values()];
	// What the row has and those pages don't is probably further on, and isn't shown twice.
	const later = lead.length - new Set(next.flatMap((n) => n.titles.map((t) => t.id))).size;
	const rest = Math.max(0, most - pages * THEIRS - later);
	const total = lead.length + rest;
	const page = Math.min(f.page, Math.max(1, Math.ceil(total / PAGE)));
	const start = (page - 1) * PAGE;
	const titles = lead.slice(start, start + PAGE);
	// From here on it is Seerr's own list.
	const from = pages * THEIRS + Math.max(0, start - lead.length);
	const to = Math.min(most, pages * THEIRS + start + PAGE - lead.length);
	if (to > from) {
		const begin = Math.floor(from / THEIRS);
		const got = await Promise.all(Array.from({ length: Math.ceil(to / THEIRS) - begin }, (_, i) => get(begin + i + 1)));
		const known = new Set(lead.map((t) => t.id));
		titles.push(...got.flatMap((g) => g.titles).slice(from - begin * THEIRS, to - begin * THEIRS).filter((t) => !known.has(t.id)));
	}
	return { titles: [...new Map(titles.map((t) => [t.id, t])).values()], total, page };
}

function decades(): Option[] {
	const now = new Date().getFullYear();
	const years = Array.from({ length: 6 }, (_, i) => String(now - i));
	const tens = Array.from({ length: Math.floor(now / 10) - 192 + 1 }, (_, i) => `${Math.floor(now / 10) * 10 - i * 10}s`);
	return [{ value: '', label: 'Any year' }, ...[...years, ...tens].map((y) => ({ value: y, label: y }))];
}

// ---- Lists of our own.

interface Entry { kind: Kind; title: string; date: string; genres: string[]; score: number; /** As in the address of its page. */ key: string; /** At TMDB. */ id: number | null; run: () => Run | ''; show: () => Found }
const entry = (item: Item, note = ''): Entry => ({
	kind: item.type === 'movie' ? 'movie' : 'tv', title: item.title, date: String(item.year ?? ''), genres: item.genres.split('|').filter(Boolean), score: 0, key: item.key, id: tmdbId(item.guids), run: () => runOfItem(item),
	show: () => ({ ...fromLibrary(item), note: note || String(item.year ?? '') })
});
async function ours(row: PagedRow, user: SessionUser, asker: Asker, sections: string[]): Promise<Entry[]> {
	if (row === 'movies') return allMovies(sections).map((i) => entry(i));
	if (row === 'episodes') return newEpisodes(sections, Infinity).map((e) => entry(e.item, plural(e.count, 'new episode')));
	if (row === 'watched') return popularHere(sections, Infinity).map((i) => entry(i));
	const [titles, movie, tv] = await Promise.all([allForYou(user, asker), genresOf('movie').catch(() => []), genresOf('tv').catch(() => [])]);
	const names = new Map([...movie, ...tv].map((g) => [g.id, g.name]));
	// None of these is in the library, so there is no need to look.
	return titles.map((t) => ({ kind: t.kind, title: t.title, date: t.date, genres: t.genres.flatMap((g) => names.get(g) ?? []), score: t.rating, key: `${t.kind}-${t.id}`, id: t.id, run: () => runFor(t.kind, t.id), show: () => fromTitle(t, asker, sections, null) }));
}
const IN_ORDER: Record<string, (a: Entry, b: Entry) => number> = { new: (a, b) => b.date.localeCompare(a.date), score: (a, b) => b.score - a.score, title: (a, b) => a.title.localeCompare(b.title) };

// ---- The page.

export interface Browse {
	row: PagedRow; title: string; filters: BrowseFilters; kinds: BrowseKind[]; items: Found[]; found: number; pages: number;
	genres: Option[]; years: Option[]; /** Where shows stand. Empty when that can't be chosen. */ states: Option[]; /** Some shows are still being looked up for that. */ looking: boolean; sorts: Option[]; country: string; /** What else has the name that was typed. */ others: Promise<Found[]> | null; /** Whether shows go on, for those of which that isn't known yet. */ runs: Promise<Record<string, Run>> | null; problem: string;
}
const TROUBLE = 'We can’t look that up right now. Please try again in a few minutes.';
const options = (all: Record<string, string>): Option[] => Object.entries(all).map(([value, label]) => ({ value, label }));

/** Looked up after the page, so it doesn't wait for that. */
function runsLater(shows: { key: string; id: number }[]): Browse['runs'] {
	const some = shows.filter((s) => !runFor('tv', s.id));
	return some.length ? knowRuns(some.map((s) => s.id), 20_000).then(() => Object.fromEntries(some.flatMap(({ key, id }) => { const run = runFor('tv', id); return run ? [[key, run]] : []; }))) : null;
}
/** With the number of each show at TMDB. What is in the library goes by another key. */
const marked = (titles: Title[], items: Found[]) => runsLater(titles.flatMap((t, i) => (t.kind === 'tv' ? [{ key: items[i].key, id: t.id }] : [])));

/** Titles by name, wherever they are. */
const search = async (q: string, asker: Asker, sections: string[], without: Set<string>) => toFound(await searchTitles(q), asker, sections).filter((t) => !without.has(t.key));

export async function browse(row: PagedRow, f: BrowseFilters, user: SessionUser, asker: Asker, sections: string[], forRow = false): Promise<Browse> {
	const page = { row, title: SECTIONS[row] as string, filters: f, kinds: [] as BrowseKind[], items: [] as Found[], found: 0, pages: 1, genres: [] as Option[], years: [] as Option[], states: row === 'popular' && f.kind === 'tv' ? STATES : ([] as Option[]), looking: false, sorts: options(ORDER[row]), country: '', others: null, runs: null, problem: '' };
	if (row === 'popular') {
		page.kinds = ['movie', 'tv'];
		try {
			if (f.q) {
				const titles = await searchTitles(f.q);
				page.items = toFound(titles, asker, sections);
				return { ...page, found: page.items.length, runs: marked(titles, page.items) };
			}
			if (f.where) {
				const kind: Kind = f.kind === 'tv' ? 'tv' : 'movie';
				const [genres, languages, country] = await Promise.all([genresOf(kind).catch(() => []), f.language ? [] : spokenBy(user, asker), f.country || (f.service.length ? homeCountry() : '')]);
				const query = toSeerr(kind, f, languages, country);
				const { found, all } = await notHere((n) => discover(kind, query, n), f.page * PAGE, asker, sections);
				const last = Math.max(1, Math.ceil(found.length / PAGE));
				const at = Math.min(f.page, last);
				const some = found.slice((at - 1) * PAGE, at * PAGE);
				return { ...page, filters: { ...f, page: at }, items: some.map((s) => s.c), runs: marked(some.map((s) => s.t), some.map((s) => s.c)), found: all ? found.length : -1, pages: last, genres: genres.map((g) => ({ value: String(g.id), label: g.name })), years: decades() };
			}
			const [genres, { titles, total, page: at }] = await Promise.all([genresOf(f.kind === 'tv' ? 'tv' : 'movie').catch(() => []), popular(user, asker, f)]);
			const only = f.genre.length === 1 && genres.find((g) => String(g.id) === f.genre[0]);
			if (only) page.title = f.kind === 'tv' ? `${only.name} shows` : / movie$/i.test(only.name) ? `${only.name}s` : `${only.name} movies`;
			if (f.from > today() && !f.to && !f.sort && !f.language && filtered(f) === 1) page.title = SECTIONS[f.kind === 'tv' ? 'soonShows' : 'soonMovies'];
			const items = f.from > today() ? dated(titles, toFound(titles, asker, sections)) : toFound(titles, asker, sections);
			return { ...page, filters: { ...f, page: at }, items, runs: marked(titles, items), found: total, pages: Math.max(1, Math.ceil(total / PAGE)), genres: genres.map((g) => ({ value: String(g.id), label: g.name })), years: decades() };
		} catch (error) {
			console.error('Titles could not be looked up:', error instanceof Error ? error.message : error);
			return { ...page, problem: TROUBLE };
		}
	}
	const all = await ours(row, user, asker, sections);
	const mixed = (row === 'watched' || row === 'forYou') && new Set(all.map((e) => e.kind)).size > 1;
	const some = all.filter((e) => (!mixed && !forRow) || f.kind === 'all' || e.kind === f.kind);
	const shows = some.length > 0 && some.every((e) => e.kind === 'tv');
	// The page has no such filters then. A row of a favorite has nothing to show.
	if (!shows && !forRow) f.state = [];
	const numbers = some.flatMap((e) => e.id ?? []);
	// Which ones were cancelled, only TMDB knows.
	if (f.state.length) await knowRuns(numbers, 8000);
	// Nobody can say. That isn't the same as none.
	const problem = f.state.length && numbers.length && !lookingUp(numbers) && !some.some((e) => e.run()) && numbers.every((id) => runOf(id) === undefined) ? TROUBLE : '';
	const has = (list: string[], ...values: string[]) => !list.length || values.some((v) => list.includes(v));
	const words = normalise(f.q).split(' ').filter(Boolean);
	const fits = some.filter((e) => has(f.genre, ...e.genres) && has(f.year, e.date.slice(0, 4)) && has(f.state, RUNS[e.run() as Run]) && words.every((w) => ` ${normalise(e.title)}`.includes(` ${w}`)));
	if (f.sort) fits.sort(IN_ORDER[f.sort]);
	const pages = Math.max(1, Math.ceil(fits.length / PAGE));
	f.page = Math.min(f.page, pages);
	const items = fits.slice((f.page - 1) * PAGE, f.page * PAGE).map((e) => e.show());
	const names = new Set(fits.map((e) => e.key));
	return {
		...page, problem, kinds: mixed ? (Object.keys(KINDS) as BrowseKind[]) : [], items, found: fits.length, pages,
		genres: [...new Set(some.flatMap((e) => e.genres))].sort((a, b) => a.localeCompare(b)).map((g) => ({ value: g, label: g })),
		years: [...new Set(some.map((e) => e.date.slice(0, 4)).filter(Boolean))].sort().reverse().map((y) => ({ value: y, label: y })),
		states: shows ? MARKS.filter((o) => seerrReady() || (o.value !== RUNS.cancelled && some.some((e) => e.run()))) : [], looking: f.state.length > 0 && lookingUp(numbers),
		// Arrives after the page itself.
		runs: row === 'forYou' && !forRow ? runsLater(items.filter((i) => i.key.startsWith('tv-')).map(({ key }) => ({ key, id: Number(key.slice(3)) }))) : null,
		others: f.q.length > 1 && seerrReady() ? search(f.q, asker, sections, names).catch(() => []) : null
	};
}

// ---- A favorite as a row on Home.

/** TMDB has other genres for shows. One without a counterpart isn't here: Horror, for instance. */
const GENRES_TV: Record<string, string> = { 16: '16', 35: '35', 80: '80', 99: '99', 18: '18', 10751: '10751', 9648: '9648', 37: '37', 28: '10759', 12: '10759', 878: '10765', 14: '10765', 10752: '10768' };
/** Empty when one of them has no counterpart. */
const genresAs = (kind: Kind, genres: string[]) => {
	const as = (g: string) => (kind === 'tv' ? [GENRES_TV[g]].filter(Boolean) : Object.keys(GENRES_TV).filter((m) => GENRES_TV[m] === g));
	return genres.every((g) => as(g).length) ? [...new Set(genres.flatMap(as))] : [];
};

const readQuery = (query: string, row: PagedRow) => readBrowse(new URL(`http://x/?${query}`), row);
/** What the filters of a favorite work for. A filter is never left out to make it fit, so some are only for movies or only for shows. */
export function kindsFor(row: PagedRow, query: string): { movie: boolean; tv: boolean; began: BrowseKind; why: string } {
	const f = readQuery(query, row);
	const only = (kind: Kind, why: string) => ({ movie: kind === 'movie', tv: kind === 'tv', began: kind, why });
	if (row === 'movies') return only('movie', '');
	if (row === 'episodes') return only('tv', '');
	if (f.state.length) return only('tv', 'Only shows have a status');
	if (row !== 'popular') return { movie: true, tv: true, began: f.kind, why: '' };
	if (f.age.length) return only('movie', 'Only movies have age ratings');
	if (f.studio) return only('movie', 'Only movies have a studio');
	if (f.genre.length && !genresAs(f.kind === 'tv' ? 'movie' : 'tv', f.genre).length) return only(f.kind as Kind, f.kind === 'tv' ? 'Movies don’t have this genre' : 'Shows don’t have this genre');
	return { movie: true, tv: true, began: f.kind, why: '' };
}

/** The filters for the other tab, and why some of them don't come along. */
export function forKind(row: PagedRow, query: string, kind: Kind): { query: string; why: string } {
	const f = readQuery(query, row);
	if (row !== 'popular' || f.kind === kind) return { query, why: '' };
	const genre = genresAs(kind, f.genre);
	const lost = [f.age.length && 'age rating', f.studio && 'studio', f.state.length && 'status', f.genre.length && !genre.length && 'genre'].filter(Boolean) as string[];
	const words = lost.length > 1 ? `${lost.slice(0, -1).join(', ')} and ${lost.at(-1)}` : lost[0];
	return { query: written(readQuery(written({ ...f, kind, genre }), row)), why: lost.length ? `The ${words} in this filter ${lost.length > 1 ? 'are' : 'is'} only for ${f.kind === 'tv' ? 'TV shows' : 'movies'}.` : '' };
}
/** The same filters for the other kind. */
const as = (f: BrowseFilters, kind: Kind): BrowseFilters => (f.kind === kind ? f : { ...f, kind, genre: genresAs(kind, f.genre) });
/** Its full page, which shows one kind at a time under Popular right now. */
export function favoritePage(row: PagedRow, query: string, shows: { movie: boolean; tv: boolean }): string {
	const f = readQuery(query, row);
	const both = shows.movie && shows.tv;
	if (row === 'popular') return both ? query : written(as(f, shows.tv ? 'tv' : 'movie'));
	return written({ ...f, kind: both ? 'all' : shows.tv ? 'tv' : 'movie' });
}

const BEST: Record<string, (a: Title, b: Title) => number> = {
	'': (a, b) => b.popularity - a.popularity, new: (a, b) => b.date.localeCompare(a.date), old: (a, b) => (a.date || '9').localeCompare(b.date || '9'), score: (a, b) => b.rating - a.rating, title: (a, b) => a.title.localeCompare(b.title)
};
/** The first titles of a favorite, movies and shows together in the order that was saved with it. */
export async function favoriteTitles(row: PagedRow, query: string, shows: { movie: boolean; tv: boolean }, most: number, user: SessionUser, asker: Asker, sections: string[]): Promise<Found[]> {
	const f = readQuery(query, row);
	const kinds = (['movie', 'tv'] as const).filter((k) => shows[k]);
	if (row !== 'popular') return (await browse(row, { ...f, kind: kinds.length > 1 ? 'all' : kinds[0] }, user, asker, sections, true)).items.slice(0, most);
	const [languages, country] = await Promise.all([f.language ? [] : spokenBy(user, asker), f.country || (f.service.length ? homeCountry() : '')]);
	if (f.where) {
		const more = await Promise.all(kinds.map(async (kind) => {
			const q = toSeerr(kind, as(f, kind), languages, country);
			// Which ones were new is kept, and how they stand now is looked at each time.
			const key = [kind, new URLSearchParams(q), most, ...sections.toSorted()].join(' ');
			const { titles, failed } = await newKept.get(key, async () => {
				const { found, failed } = await notHere((n) => discover(kind, q, n, true), most, asker, sections, ROW_DEEP);
				return { titles: found.map((x) => x.t), failed };
			});
			// Some may be missing, so the next look asks again.
			if (failed) newKept.drop(key);
			return toFound(titles, asker, sections).flatMap((c, i) => (isNew(c) ? [{ t: titles[i], c }] : []));
		}));
		return more.flat().sort((a, b) => (more.length > 1 ? BEST[f.sort](a.t, b.t) : 0)).slice(0, most).map((x) => x.c);
	}
	const lists = await Promise.all(kinds.map(async (kind) => (await discover(kind, toSeerr(kind, as(f, kind), languages, country), 1, true)).titles));
	const titles = lists.length > 1 ? lists.flat().sort(BEST[f.sort]) : lists.flat();
	return toFound(titles.slice(0, most), asker, sections);
}
