/** The parts of Home that can be put in another order, or turned off. The big picture always stays on top. */
export const SECTIONS = {
	requests: 'Your requests',
	movies: 'New movies',
	episodes: 'New episodes',
	forYou: 'For you',
	tv: 'Recorded from TV',
	week: 'Coming this week',
	watched: 'Popular here',
	popular: 'Popular right now',
	genres: 'Movie genres'
} as const;
export type SectionId = keyof typeof SECTIONS;

/** The rows with a page of their own, and its address. */
export const PAGES = { movies: 'new-movies', episodes: 'new-episodes', forYou: 'for-you', watched: 'popular-here', popular: 'popular' } as const;
export type PagedRow = keyof typeof PAGES;
/** These stay off until somebody turns them on. */
const OFF: readonly SectionId[] = ['genres'];

/** A saved order, made complete: unknown names are dropped, and anything new goes at the end. */
export function arrange(saved: string): SectionId[] {
	const all = Object.keys(SECTIONS) as SectionId[];
	const known = [...new Set(saved.split(',').map((id) => id.replace('-', '')))].filter((id): id is SectionId => all.includes(id as SectionId));
	return [...known, ...all.filter((id) => !known.includes(id))];
}

/** The parts somebody turned off. They are saved with a minus in front, and keep their place. */
export const turnedOff = (saved: string): SectionId[] => {
	const said = saved.split(',');
	return arrange(saved).filter((id) => said.includes(`-${id}`) || (OFF.includes(id) && !said.includes(id)));
};
export const toSave = (order: SectionId[], off: SectionId[]) => order.map((id) => (off.includes(id) ? `-${id}` : id)).join(',');
