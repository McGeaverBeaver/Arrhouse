import type { Found, Place } from './types.ts';

/** What nobody knows the year of goes to the end, unless it can be watched here or belongs to a series. */
export function datedFirst<T extends Pick<Found, 'meta' | 'play' | 'place'>>(list: T[]): T[] {
	const last = (t: T) => !t.play && !t.place && !/\b(18|19|20|21)\d\d\b/.test(t.meta);
	return [...list.filter((t) => !last(t)), ...list.filter(last)];
}

/** Puts the movies of a series next to each other, in the order they came out, where the first of them was found. Everything else keeps its order. */
export function together<T extends { key: string; place?: Place }>(list: T[]): T[] {
	const done = new Set<number>();
	return list.flatMap((t) => {
		if (!t.place) return [t];
		if (done.has(t.place.id)) return [];
		done.add(t.place.id);
		return list.filter((o) => o.place?.id === t.place!.id).sort((a, b) => a.place!.at - b.place!.at);
	});
}
const bare = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** For the page of results: what is called exactly that, then each series, then everything else. */
export function arranged<T extends { key: string; title: string; place?: Place }>(list: T[], q: string): { first: T[]; series: { place: Place; titles: T[] }[]; others: T[] } {
	const groups = inGroups(list);
	const singles = groups.filter((g) => !g.series).flatMap((g) => g.titles);
	const series = groups.flatMap((g) => (g.series ? [{ place: g.series, titles: g.titles }] : []));
	const first = series.length ? singles.filter((t) => bare(t.title) === bare(q)) : [];
	return { first, series, others: singles.filter((t) => !first.includes(t)) };
}
/** The same, with more than one movie of a series as a group. */
export function inGroups<T extends { key: string; place?: Place }>(list: T[]): { series: Place | null; titles: T[] }[] {
	const groups: { series: Place | null; titles: T[] }[] = [];
	for (const t of together(list)) {
		const last = groups.at(-1);
		const id = t.place && list.filter((o) => o.place?.id === t.place!.id).length > 1 ? t.place.id : 0;
		if (last && (last.series?.id ?? 0) === id) last.titles.push(t);
		else groups.push({ series: id ? t.place! : null, titles: [t] });
	}
	return groups;
}
