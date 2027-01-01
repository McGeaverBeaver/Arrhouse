/** Everything from one to the other, whichever comes first. Empty when one of them isn't in the list. */
export function between<T>(list: readonly T[], from: (x: T) => boolean, to: (x: T) => boolean): T[] {
	const [a, b] = [list.findIndex(from), list.findIndex(to)].sort((x, y) => x - y);
	return a < 0 ? [] : list.slice(a, b + 1);
}
/** Holding Shift would mark the text on the way. */
export const noMarking = (e: MouseEvent) => e.shiftKey && e.preventDefault();
