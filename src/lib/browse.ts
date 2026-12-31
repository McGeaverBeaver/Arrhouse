/** The filters on the pages behind the rows of Home. */
export const KINDS = { all: 'All', movie: 'Movies', tv: 'TV shows' } as const;
export type BrowseKind = keyof typeof KINDS;

export const AGES = ['G', 'PG', 'PG-13', 'R', 'NC-17', 'NR'];
/** Seerr's numbers for where a show stands. */
export const STATES = { 0: 'Still running', 2: 'In production', 1: 'Planned', 3: 'Ended', 4: 'Canceled', 5: 'Pilot' };
/** From the first to the last means that it doesn't matter. */
export const LIMITS = { length: [0, 300], score: [0, 10], votes: [0, 1000] } as const;
export type Limit = keyof typeof LIMITS;

/** A name goes with the number, so the page can say it without asking. */
export interface Named { id: number; name: string }

/** `null` stands for no filter, and an empty list too. */
export interface BrowseFilters {
	kind: BrowseKind; q: string; genre: string[]; year: string[]; sort: string; page: number;
	from: string; to: string; service: number[]; country: string; studio: Named | null; with: Named[]; without: Named[]; language: string; age: string[]; state: string[];
	length: [number, number]; score: [number, number]; votes: [number, number];
}
export interface Option { value: string; label: string }
/** What the filters behind the button offer, asked for once somebody opens them. */
export interface Choices { country: string; countries: Option[]; services: { id: number; name: string; logo: string }[]; languages: Option[] }

/** How many of the filters behind the button are set. */
export const setBehind = (f: BrowseFilters): number =>
	[f.from || f.to, f.studio, f.with.length, f.without.length, f.language, f.age.length, f.state.length, ...(Object.keys(LIMITS) as Limit[]).map((l) => f[l][0] !== LIMITS[l][0] || f[l][1] !== LIMITS[l][1])].filter(Boolean).length;
