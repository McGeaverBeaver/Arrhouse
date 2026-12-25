/** The parts of Home that can be put in another order, or turned off. The big picture always stays on top. */
export const SECTIONS = {
	requests: 'Your requests',
	movies: 'New movies',
	episodes: 'New episodes',
	forYou: 'For you',
	tv: 'Recorded from TV',
	week: 'Coming this week',
	watched: 'Popular here',
	popular: 'Popular right now'
} as const;
export type SectionId = keyof typeof SECTIONS;

/** A saved order, made complete: unknown names are dropped, and anything new goes at the end. */
export function arrange(saved: string): SectionId[] {
	const all = Object.keys(SECTIONS) as SectionId[];
	const known = [...new Set(saved.split(',').map((id) => id.replace('-', '')))].filter((id): id is SectionId => all.includes(id as SectionId));
	return [...known, ...all.filter((id) => !known.includes(id))];
}

/** The parts somebody turned off. They are saved with a minus in front, and keep their place. */
export const turnedOff = (saved: string): SectionId[] => arrange(saved).filter((id) => saved.split(',').includes(`-${id}`));
export const toSave = (order: SectionId[], off: SectionId[]) => order.map((id) => (off.includes(id) ? `-${id}` : id)).join(',');
