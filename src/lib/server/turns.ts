const last = new Map<string, Promise<unknown>>();
/** Lets work on the same thing wait for each other, in the order it came. */
export function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
	const mine = (last.get(key) ?? Promise.resolve()).then(work, work);
	const settled = mine.then(() => {}, () => {}).then(() => void (last.get(key) === settled && last.delete(key)));
	last.set(key, settled);
	return mine;
}
