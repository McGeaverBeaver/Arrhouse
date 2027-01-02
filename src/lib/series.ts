import type { Place } from './types.ts';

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
