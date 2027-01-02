/** The filters on the pages behind the rows of Home. */
export const KINDS = { all: 'All', movie: 'Movies', tv: 'TV shows' } as const;
export type BrowseKind = keyof typeof KINDS;

export const AGES = ['G', 'PG', 'PG-13', 'R', 'NC-17', 'NR'];
/** Where a show stands, by Seerr's numbers, in the order of the menu. */
export const STATES: Option[] = [['0', 'Running'], ['3', 'Ended'], ['4', 'Cancelled'], ['1', 'Planned'], ['5', 'Pilot']].map(([value, label]) => ({ value, label }));
/** From the first to the last means that it doesn't matter. */
export const LIMITS = { length: [0, 300], score: [0, 10], votes: [0, 1000] } as const;
export type Limit = keyof typeof LIMITS;

/** A name goes with the number, so the page can say it without asking. */
export interface Named { id: number; name: string }

/** `null` stands for no filter, and an empty list too. */
export interface BrowseFilters {
	kind: BrowseKind; q: string; genre: string[]; year: string[]; sort: string; page: number; /** Only what isn't in the library, or only what this person hasn't watched. */ where: '' | 'not' | 'unseen';
	/** Every one of the genres at once. */ mix: '' | 'all'; /** Genres that stay away. */ skip: string[];
	/** Actors and directors, all of them in one title. */ who: Named[];
	/** Not older than so many years, and zero for any age. */ young: number; /** With `young`: older shows too, as long as they go on. */ still: boolean;
	from: string; to: string; service: number[]; country: string; /** Any of these, for movies. */ studio: Named[]; /** For shows. Seerr takes one. */ channel: Named | null; with: Named[]; without: Named[]; language: string; age: string[]; state: string[];
	length: [number, number]; score: [number, number]; votes: [number, number];
}
export interface Option { value: string; label: string }
/** The choices for `young`. */
export const YEARS = [1, 2, 3, 5, 10, 15, 20, 30];
/** What the filters behind the button offer, asked for once somebody opens them. */
export interface Choices { country: string; countries: Option[]; services: { id: number; name: string; logo: string }[]; languages: Option[] }

/** Filters somebody saved for themselves, for one of the pages. `query` is what `written` made of them. */
export interface Favorite { id: number; name: string; query: string; /** The same for the other tab, and what doesn't come along. */ also?: { query: string; why: string } }
export const MAX_FAVORITE = 40;

/** The filters as in the address, always in the same order, so two sets can be compared. What is searched for and the page don't belong to them. */
export function written(f: BrowseFilters): string {
	const q = new URLSearchParams({ kind: f.kind });
	const add = (name: string, values: (string | number)[]) => values.map(String).sort().forEach((v) => v && q.append(name, v));
	const names = (list: Named[]) => list.map((n) => `${n.id}-${n.name}`);
	add('genre', f.genre);
	if (f.genre.length > 1) add('mix', [f.mix]);
	add('skip', f.skip);
	add('who', names(f.who));
	add('year', f.year);
	add('service', f.service);
	if (f.service.length) add('country', [f.country]);
	for (const name of ['from', 'to', 'language', 'where', 'sort'] as const) add(name, [f[name]]);
	if (f.young) add('young', [f.young]);
	if (f.young && f.still) add('still', ['1']);
	add('studio', names(f.studio));
	add('channel', names(f.channel ? [f.channel] : []));
	add('with', names(f.with));
	add('without', names(f.without));
	add('age', f.age);
	add('state', f.state);
	for (const l of Object.keys(LIMITS) as Limit[]) if (f[l][0] !== LIMITS[l][0] || f[l][1] !== LIMITS[l][1]) q.append(l, f[l].join('-'));
	return String(q);
}

/** How many of the filters behind the button are set. */
export const setBehind = (f: BrowseFilters): number =>
	[f.mix && f.genre.length > 1, f.who.length, f.from || f.to, f.young, f.skip.length, f.studio.length, f.channel, f.with.length, f.without.length, f.language, f.age.length, ...(Object.keys(LIMITS) as Limit[]).map((l) => f[l][0] !== LIMITS[l][0] || f[l][1] !== LIMITS[l][1])].filter(Boolean).length;

/** What a genre shows before anybody touches a filter, for movies and for shows, as `written` without the genre. Empty means everything. */
export type GenreDefaults = Record<'movie' | 'tv', string>;
