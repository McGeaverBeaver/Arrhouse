import type { Room } from './types.ts';

/** Which seasons of a show are approved by themselves, the lowest first. The button and the server both go by this. */
export function fits({ itself, had, show, left }: Room, seasons: number[]): number[] {
	if (!itself) return [];
	const all = new Set(had);
	return seasons.toSorted((a, b) => a - b).filter((n) => {
		if ((left !== null && left < 1) || (show && !all.has(n) && all.size >= show)) return false;
		all.add(n);
		if (left !== null) left--;
		return true;
	});
}
