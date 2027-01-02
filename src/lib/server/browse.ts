import type { Found, Run, SessionUser } from '#lib/types.ts';
import { AGES, KINDS, LIMITS, setBehind, STATES, written, YEARS, type BrowseFilters, type BrowseKind, type Limit, type Named, type Option } from '#lib/browse.ts';
import { SECTIONS, type PagedRow } from '#lib/home.ts';
import { allForYou, allPopular, spokenBy } from './foryou.js';
import { fromLibrary, fromTitle, runFor, type Asker } from './requests.js';
import { popularHere } from './services/history.js';
import { PATIENCE, seenBy } from './services/seen.js';
import { allMovies, findNumbers, newEpisodes, type Item } from './services/media.js';
import { jobOf } from './people.js';
import { discover, discoverSoon, genresOf, homeCountry, knowRuns, lookingUp, personOf, searchTitles, seerrReady, tmdbId, newKept, type Kind, type Title } from './services/seerr.js';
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
/** More hardly ever were in one title. */
const MOST_PEOPLE = 4;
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
	const who = theirs ? words('who').slice(0, MOST_PEOPLE) : [];
	// What somebody was in comes as a list of its own, and nothing there says more than this about a title.
	const wide = theirs && !who.length;
	const young = YEARS.find((y) => String(y) === one('young')) ?? 0;
	return {
		who, mix: theirs && one('mix') === 'all' ? 'all' : '', skip: theirs ? all('skip').filter((g) => /^\d{1,6}$/.test(g)) : [],
		young: theirs ? young : 0, still: theirs && !movie && young > 0 && one('still') === '1',
		kind, q: one('q'), genre: theirs ? all('genre').filter((g) => /^\d{1,6}$/.test(g)) : all('genre'), year: all('year').filter((y) => /^(19|20)\d\ds?$/.test(y)),
		sort: Object.hasOwn(ORDER[row], one('sort')) ? one('sort') : '', page: Math.min(LAST, Math.max(1, Math.trunc(Number(one('page'))) || 1)),
		where: theirs ? ((['not', 'unseen'] as const).find((w) => w === one('where')) ?? '') : '',
		from: theirs ? day('from') : '', to: theirs ? day('to') : '',
		service: wide ? all('service').filter((s) => /^[1-9]\d{0,5}$/.test(s)).map(Number) : [], country: wide && /^[A-Z]{2}$/.test(one('country')) ? one('country') : '',
		studio: wide && movie ? words('studio') : [], channel: wide && !movie ? (named(one('channel'))[0] ?? null) : null, with: wide ? words('with') : [], without: wide ? words('without') : [],
		language: theirs && /^(all|[a-z]{2})$/.test(one('language')) ? one('language') : '',
		// TMDB says nothing about ages for lists of shows, and nothing about where a movie stands.
		age: wide && movie ? all('age').filter((a) => AGES.includes(a)) : [], state: movie || who.length ? [] : [...new Set(all('state').map((s) => (s === MAKING ? '0' : s)))].filter((s) => (theirs ? STATES : MARKS).some((o) => o.value === s)),
		length: wide ? between('length') : [...LIMITS.length], score: theirs ? between('score') : [...LIMITS.score], votes: theirs ? between('votes') : [...LIMITS.votes]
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

/** The first day that isn't too old. */
function since(years: number): string {
	const d = new Date();
	return new Date(d.getFullYear() - years, d.getMonth(), d.getDate()).toLocaleDateString('en-CA');
}
const dayBefore = (date: string) => new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);
/** The days that the filters ask for, both of them counted. Empty for no limit. */
function daysOf(f: BrowseFilters): { from: string; to: string } {
	// A year and a date both count.
	const [first, last] = f.year[0]?.endsWith('s') ? [f.year[0].slice(0, 4), f.year[0].slice(0, 3) + 9] : [f.year[0], f.year[0]];
	const from = [f.from, first ? `${first}-01-01` : ''].sort().at(-1)!;
	return { from, to: [f.to, last ? `${last}-12-31` : ''].filter(Boolean).sort()[0] ?? (f.sort === 'new' && !from ? today() : '') };
}

/** With `older`, the shows that go on and are too old for `young`. */
function toSeerr(kind: Kind, f: BrowseFilters, languages: string[], country: string, older = false): Record<string, string> {
	const q: Record<string, string> = { sortBy: SORTS[f.sort][kind === 'tv' ? 1 : 0] };
	const set = (name: string, value: string | number) => void (value !== '' && (q[name] = String(value)));
	set('genre', f.genre.join(f.mix ? ',' : '|'));
	const days = daysOf(f);
	const edge = f.young ? since(f.young) : '';
	const from = older ? days.from : [days.from, edge].sort().at(-1)!;
	const to = older ? [days.to, dayBefore(edge)].filter(Boolean).sort()[0] : days.to;
	set(kind === 'tv' ? 'firstAirDateGte' : 'primaryReleaseDateGte', from);
	set(kind === 'tv' ? 'firstAirDateLte' : 'primaryReleaseDateLte', to);
	if (f.service.length) Object.assign(q, { watchProviders: f.service.join('|'), watchRegion: country });
	set('studio', f.studio.map((s) => s.id).join('|'));
	set('network', f.channel?.id ?? '');
	set('keywords', f.with.map((k) => k.id).join(','));
	set('excludeKeywords', f.without.map((k) => k.id).join(','));
	// Without this Seerr would use the language that is set there.
	set('language', f.language || languages.join('|') || 'all');
	if (f.age.length) Object.assign(q, { certification: f.age.join('|'), certificationCountry: 'US' });
	set('status', older ? `0|${MAKING}` : f.state.flatMap((s) => (s === '0' ? [s, MAKING] : [s])).join('|'));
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
/** So many are looked at together. */
const HANDFUL = 60;

interface List { next: () => Promise<Title | undefined>; /** Nothing comes after this. */ over: () => boolean; failed: () => boolean }
/** Hands out what Seerr finds one by one, and asks for three pages at a time. */
function pagesOf(get: (page: number) => Promise<{ titles: Title[]; total: number }>, deep: number): List {
	const waiting: Title[] = [];
	let [at, over, failed] = [1, false, false];
	return {
		async next() {
			while (!waiting.length && !over && at <= deep) {
				const first = at;
				const got = await Promise.all([first, first + 1, first + 2].map((page) => (page === first ? get(page) : get(page).catch(() => ((failed = true), { titles: [], total: 0 })))));
				waiting.push(...got.flatMap((g) => g.titles));
				at += 3;
				over = (at - 1) * THEIRS >= got[0].total;
			}
			return waiting.shift();
		},
		over: () => over && !waiting.length, failed: () => failed
	};
}
/** Two lists in the same order as one. */
function together(a: List, b: List, sort: string): List {
	let [one, two]: (Title | undefined)[] = [];
	let count = 0;
	return {
		async next() {
			[one, two] = await Promise.all([one ?? a.next(), two ?? b.next()]);
			count++;
			// By date the older ones would never have their turn, so every fourth is one of those.
			const second = two && (!one || (sort === 'new' ? count % 4 === 0 : BEST[sort](two, one) < 0));
			const next = second ? two : one;
			if (second) two = undefined;
			else one = undefined;
			return next;
		},
		over: () => !one && !two && a.over() && b.over(), failed: () => a.failed() || b.failed()
	};
}

/** What somebody did for a title that makes it one of theirs: a part in it, or directing it. */
/** What they all were in or worked on. Seerr has that as a list for each of them, so the filters are applied here. */
async function byPeople(kind: Kind, f: BrowseFilters, jobs: Map<number, string>): Promise<List> {
	const lists = await Promise.all(f.who.map(async (w) => new Map((await personOf(w.id)).credits.filter((c) => c.title.kind === kind && !c.guest).map((c) => {
		// With several people there is no room to say who did what.
		if (f.who.length === 1) jobs.set(c.title.id, jobOf(c));
		return [c.title.id, c.title];
	}))));
	const { from, to } = daysOf(f);
	const edge = f.young ? since(f.young) : '';
	const old = (t: Title) => t.date < edge && !(f.still && runFor('tv', t.id) === 'running');
	const both = [...(lists[0]?.values() ?? [])].filter((t) => lists.every((l) => l.has(t.id)));
	// Whether an old show goes on may not be known yet.
	if (f.still) await knowRuns(both.filter((t) => t.date < edge).map((t) => t.id), 8000);
	const fits = both.filter((t) =>
		(!f.genre.length || (f.mix ? f.genre.every((g) => t.genres.includes(Number(g))) : f.genre.some((g) => t.genres.includes(Number(g))))) &&
		(!from || t.date >= from) && (!to || (t.date && t.date <= to)) && (!edge || !old(t)) &&
		(!/^..$/.test(f.language) || t.language === f.language) &&
		t.rating >= f.score[0] && t.rating <= f.score[1] && t.votes >= f.votes[0] && (f.votes[1] === LIMITS.votes[1] || t.votes <= f.votes[1]) &&
		// A ten from three people isn't the best.
		(f.sort !== 'score' || f.votes[0] > 0 || t.votes >= 50));
	fits.sort(BEST[f.sort]);
	return { next: async () => fits.shift(), over: () => !fits.length, failed: () => false };
}

interface Viewer { user: SessionUser; asker: Asker; sections: string[] }
/** Seerr has no such filter, so what it finds is gone through here. */
const ownWay = (f: BrowseFilters) => !!(f.where || f.skip.length || f.who.length || f.still);
/** What is left of these, with how they stand now. */
async function keep(titles: Title[], f: BrowseFilters, { user, asker, sections }: Viewer, until: number): Promise<{ left: { t: Title; c: Found }[]; sure: boolean }> {
	const some = titles.filter((t) => !t.genres.some((g) => f.skip.includes(String(g))));
	const { seen, sure } = f.where === 'unseen' ? await seenBy(user, sections, some, until) : { seen: new Set<string>(), sure: true };
	const left = toFound(some, asker, sections).flatMap((c, i) => ((f.where === 'not' && !isNew(c)) || seen.has(`${some[i].kind}-${some[i].id}`) ? [] : [{ t: some[i], c }]));
	return { left, sure };
}
async function gather(kind: Kind, f: BrowseFilters, viewer: Viewer, enough: number, forRow = false): Promise<{ found: { t: Title; c: Found }[]; all: boolean; failed: boolean; /** Whether everything that was watched is left out. */ sure: boolean }> {
	let list: List;
	const jobs = new Map<number, string>();
	if (f.who.length) list = await byPeople(kind, f, jobs);
	else {
		const [languages, country] = await Promise.all([f.language ? [] : spokenBy(viewer.user, viewer.asker), f.country || (f.service.length ? homeCountry() : '')]);
		const from = (older: boolean) => { const q = toSeerr(kind, f, languages, country, older); return pagesOf((page) => discover(kind, q, page, forRow), forRow ? ROW_DEEP : DEEP); };
		list = f.still && !f.state.length ? together(from(false), from(true), f.sort) : from(false);
	}
	const found = new Map<string, { t: Title; c: Found }>();
	// Seerr's own time doesn't count.
	let left = PATIENCE;
	let sure = true;
	for (let more = true; more && found.size <= enough; ) {
		const some: Title[] = [];
		while (some.length < HANDFUL && more) {
			const t = await list.next();
			if (t) some.push(t);
			else more = false;
		}
		const begun = Date.now();
		const kept = await keep(some, f, viewer, begun + left);
		sure &&= kept.sure;
		for (const x of kept.left) found.set(`${x.t.kind}-${x.t.id}`, jobs.get(x.t.id) ? { t: x.t, c: { ...x.c, job: jobs.get(x.t.id) } } : x);
		left -= Date.now() - begun;
	}
	// A page that failed isn't the end of the list.
	return { found: [...found.values()], all: list.over() && !list.failed(), failed: list.failed(), sure };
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

/** A page about one genre, a mix of them, or somebody is called that. */
function titleOf(f: BrowseFilters, genres: { id: number; name: string }[]): string {
	const names = f.genre.length === 1 || (f.mix && f.genre.length === 2) ? genres.filter((g) => f.genre.includes(String(g.id))).map((g) => g.name) : [];
	const word = f.kind === 'tv' ? 'shows' : 'movies';
	const about = names.length === 1 && / movie$/i.test(names[0]) && word === 'movies' ? `${names[0]}s` : names.length ? `${names.join(' & ')} ${word}` : '';
	const who = f.who.map((w) => w.name).join(' and ');
	return who ? `${about || (f.kind === 'tv' ? 'Shows' : 'Movies')} with ${who}` : about || (SECTIONS.popular as string);
}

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
			if (ownWay(f)) {
				const kind: Kind = f.kind === 'tv' ? 'tv' : 'movie';
				const [genres, { found, all }] = await Promise.all([genresOf(kind).catch(() => []), gather(kind, f, { user, asker, sections }, f.page * PAGE)]);
				const last = Math.max(1, Math.ceil(found.length / PAGE));
				const at = Math.min(f.page, last);
				const some = found.slice((at - 1) * PAGE, at * PAGE);
				const titles = some.map((s) => s.t);
				const items = f.from > today() ? dated(titles, some.map((s) => s.c)) : some.map((s) => s.c);
				return { ...page, title: titleOf(f, genres), filters: { ...f, page: at }, items, runs: marked(titles, items), found: all ? found.length : -1, pages: last, genres: genres.map((g) => ({ value: String(g.id), label: g.name })), years: decades() };
			}
			const [genres, { titles, total, page: at }] = await Promise.all([genresOf(f.kind === 'tv' ? 'tv' : 'movie').catch(() => []), popular(user, asker, f)]);
			page.title = titleOf(f, genres);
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
const genresAs = (kind: Kind, genres: string[], mix = '') => {
	const as = (g: string) => (kind === 'tv' ? [GENRES_TV[g]].filter(Boolean) : Object.keys(GENRES_TV).filter((m) => GENRES_TV[m] === g));
	// One of theirs can be two of ours, and nothing needs to be both.
	if (mix && genres.length > 1 && genres.some((g) => as(g).length > 1)) return [];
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
	if (f.studio.length) return only('movie', 'Only movies have a studio');
	if (f.channel) return only('tv', 'Only shows have a channel');
	if (f.genre.length && !genresAs(f.kind === 'tv' ? 'movie' : 'tv', f.genre, f.mix).length) return only(f.kind as Kind, f.kind === 'tv' ? 'Movies don’t have this genre' : 'Shows don’t have this genre');
	return { movie: true, tv: true, began: f.kind, why: '' };
}

/** The filters for the other tab, and why some of them don't come along. */
export function forKind(row: PagedRow, query: string, kind: Kind): { query: string; why: string } {
	const f = readQuery(query, row);
	if (row !== 'popular' || f.kind === kind) return { query, why: '' };
	const genre = genresAs(kind, f.genre, f.mix);
	const lost = [f.age.length && 'age rating', f.studio.length && 'studio', f.channel && 'channel', f.state.length && 'status', f.genre.length && !genre.length && 'genre'].filter(Boolean) as string[];
	const words = lost.length > 1 ? `${lost.slice(0, -1).join(', ')} and ${lost.at(-1)}` : lost[0];
	return { query: written(readQuery(written({ ...as(f, kind), genre }), row)), why: lost.length ? `The ${words} in this filter ${lost.length > 1 ? 'are' : 'is'} only for ${f.kind === 'tv' ? 'TV shows' : 'movies'}.` : '' };
}
/** The same filters for the other kind. */
const as = (f: BrowseFilters, kind: Kind): BrowseFilters => (f.kind === kind ? f : { ...f, kind, genre: genresAs(kind, f.genre, f.mix), skip: f.skip.flatMap((g) => genresAs(kind, [g])) });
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
	const viewer = { user, asker, sections };
	if (ownWay(f)) {
		const more = await Promise.all(kinds.map(async (kind) => {
			const theirs = as(f, kind);
			const languages = f.language ? [] : await spokenBy(user, asker);
			// Which ones these are is kept, and how they stand now is looked at each time. What somebody watched is only theirs.
			const key = [today(), f.where === 'unseen' ? `for ${user.id}` : '', written(theirs), languages, most, ...sections.toSorted()].join(' ');
			const { titles, failed } = await newKept.get(key, async () => {
				const { found, failed, sure } = await gather(kind, theirs, viewer, most, true);
				return { titles: found.map((x) => x.t), failed: failed || !sure };
			});
			// Some may be missing, or watched and not known yet, so the next look asks again.
			if (failed) newKept.drop(key);
			return (await keep(titles, theirs, viewer, Date.now() + PATIENCE)).left;
		}));
		return more.flat().sort((a, b) => (more.length > 1 ? BEST[f.sort](a.t, b.t) : 0)).slice(0, most).map((x) => x.c);
	}
	const [languages, country] = await Promise.all([f.language ? [] : spokenBy(user, asker), f.country || (f.service.length ? homeCountry() : '')]);
	const lists = await Promise.all(kinds.map(async (kind) => (await discover(kind, toSeerr(kind, as(f, kind), languages, country), 1, true)).titles));
	const titles = lists.length > 1 ? lists.flat().sort(BEST[f.sort]) : lists.flat();
	return toFound(titles.slice(0, most), asker, sections);
}
