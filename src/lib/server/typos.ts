/** How much of a word may be wrong. Short words and numbers have to be right, or everything would match. */
const allowed = (word: string) => (word.length < 4 || /\d/.test(word) ? 0 : word.length < 8 ? 1 : 2);

/**
 * The fewest mistakes between what was typed and any beginning of a word: a wrong, missing or
 * extra letter, or two that changed places. Stops counting at `most`.
 */
export function mistakes(typed: string, word: string, most: number): number {
	const width = Math.min(word.length, typed.length + most);
	if (width < typed.length - most) return Infinity;
	let before: number[] = [];
	let last = Array.from({ length: width + 1 }, (_, i) => i);
	for (let i = 1; i <= typed.length; i++) {
		const row = [i];
		let best = i;
		for (let j = 1; j <= width; j++) {
			let n = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + Number(typed[i - 1] !== word[j - 1]));
			if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) n = Math.min(n, before[j - 2] + 1);
			row.push(n);
			if (n < best) best = n;
		}
		if (best > most) return Infinity;
		before = last;
		last = row;
	}
	const fewest = Math.min(...last);
	return fewest <= most ? fewest : Infinity;
}

/** How far off a title is, both already normalised. 0 is a match, Infinity is something else. */
export function distance(query: string, title: string): number {
	const typed = query.split(' ').filter(Boolean).slice(0, 8);
	const words = title.split(' ').filter(Boolean);
	if (!typed.length || !words.length) return Infinity;
	let total = 0;
	let slips = 0;
	for (const t of typed) {
		const most = allowed(t);
		let best = Infinity;
		for (const w of words) best = Math.min(best, mistakes(t, w, most));
		// One small word may be wrong when the rest is right: "teh long tide".
		if (best === Infinity && t.length < 4 && !/\d/.test(t) && slips++ === 0) best = 2;
		total += best;
		if (total === Infinity) break;
	}
	if (slips && !typed.some((t) => t.length > 3)) total = Infinity;
	// "spiderman" for "Spider-Man", and "star wars" typed as one word or cut in the wrong place.
	const glued = typed.join('');
	if (glued.length > 4) for (let i = 0; i < words.length; i++) total = Math.min(total, mistakes(glued, words.slice(i).join(''), allowed(glued)));
	return total;
}

/** The closest ones first. What is equally close keeps its order. */
export function nearest<T>(query: string, list: Iterable<T>, title: (one: T) => string, limit: number): T[] {
	const found: { one: T; far: number; length: number }[] = [];
	for (const one of list) {
		const far = distance(query, title(one));
		if (far !== Infinity) found.push({ one, far, length: title(one).length });
	}
	return found.sort((a, b) => a.far - b.far || a.length - b.length).slice(0, limit).map((f) => f.one);
}
