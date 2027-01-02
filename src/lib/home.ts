/** The parts of Home that can be put in another order, or turned off. The big picture always stays on top. */
export const SECTIONS = {
	requests: 'Your requests',
	leaving: 'Leaving soon',
	movies: 'New movies',
	episodes: 'New episodes',
	forYou: 'For you',
	tv: 'Recorded from TV',
	week: 'Calendar',
	watched: 'Popular here',
	popular: 'Popular right now',
	soonMovies: 'Upcoming movies',
	soonShows: 'Upcoming TV shows',
	genres: 'Genres'
} as const;
export type SectionId = keyof typeof SECTIONS;

/** The rows with a page of their own, and its address. */
export const PAGES = { movies: 'new-movies', episodes: 'new-episodes', forYou: 'for-you', watched: 'popular-here', popular: 'popular' } as const;
export type PagedRow = keyof typeof PAGES;
/** These stay off until somebody turns them on. */
const OFF: readonly SectionId[] = [];

/** A favorite filter of somebody as a row on their Home. */
export type FavoriteId = `fav${number}`;
export type RowId = SectionId | FavoriteId;
export type Shows = Record<'movie' | 'tv', boolean>;
/** `may` is what the filters in it work for, and `why` says why one of the two is missing. */
export interface FavoriteRow { id: FavoriteId; name: string; may: Shows; why: string; shows: Shows }

/** A saved order, made complete: unknown names are dropped, and anything new goes at the end. */
export function arrange(saved: string): SectionId[];
export function arrange(saved: string, favorites: FavoriteId[]): RowId[];
export function arrange(saved: string, favorites: FavoriteId[] = []): RowId[] {
	const all: RowId[] = [...(Object.keys(SECTIONS) as SectionId[]), ...favorites];
	const known = [...new Set(saved.split(',').map((id) => id.replace('-', '').replace(/\..*$/, '')))].filter((id): id is RowId => all.includes(id as RowId));
	const order = [...known, ...all.filter((id) => !known.includes(id))];
	// This one counts in days, so it isn't at the bottom for those who saved an order before it was there.
	if (known.length && !known.includes('leaving')) order.splice(order.indexOf('requests') + 1, 0, ...order.splice(order.indexOf('leaving'), 1));
	return order;
}

/** The parts somebody turned off. They are saved with a minus in front, and keep their place. */
export function turnedOff(saved: string): SectionId[];
export function turnedOff(saved: string, favorites: FavoriteId[]): RowId[];
export function turnedOff(saved: string, favorites: FavoriteId[] = []): RowId[] {
	const said = saved.split(',').map((id) => id.replace(/\..*$/, ''));
	return arrange(saved, favorites).filter((id) => said.includes(`-${id}`) || ((OFF.includes(id as SectionId) || favorites.includes(id as FavoriteId)) && !said.includes(id)));
}
/** What the row of a favorite shows, saved behind its name: "fav12.m", "fav12.t" or "fav12.mt". */
export function showsIn(saved: string, id: FavoriteId): Shows | null {
	const said = saved.split(',').map((x) => x.replace('-', '').split('.')).find(([name]) => name === id)?.[1];
	return said ? { movie: said.includes('m'), tv: said.includes('t') } : null;
}
const letters = (s: Shows) => `${s.movie ? 'm' : ''}${s.tv ? 't' : ''}`;
export const toSave = (order: RowId[], off: RowId[], shows: Partial<Record<RowId, Shows>> = {}) =>
	order.map((id) => `${off.includes(id) ? '-' : ''}${id}${shows[id] && letters(shows[id]) ? `.${letters(shows[id])}` : ''}`).join(',');
