import sharp from 'sharp';

/** A logo with fewer tones than this between its dark and its light parts is one shape. */
const APART = 55;

/**
 * A logo in whites, for a dark card. What is enclosed by another tone, such as letters on a tile, becomes a hole, so it
 * can be read whatever its colours were. Null when nothing would be left to recognize.
 */
export async function whiteLogo(bytes: Buffer): Promise<Buffer | null> {
	const { data, info: { width: w, height: h } } = await sharp(bytes).resize({ width: 300, height: 300, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
	const size = w * h;
	const light = new Float32Array(size);
	const levels = new Uint32Array(256);
	let all = 0;
	for (let i = 0; i < size; i++) {
		const at = i * 4;
		light[i] = 0.2126 * data[at] + 0.7152 * data[at + 1] + 0.0722 * data[at + 2];
		if (data[at + 3] > 127) levels[Math.round(light[i])]++, all++;
	}
	if (!all) return null;
	const { edge, apart } = halves(levels, all);
	const out = new Uint8Array(size * 4);
	const draw = (i: number, seen: boolean) => {
		// Dark parts are the brightest, and light ones a little less, so they can still be told apart.
		out.fill(apart < APART ? 255 : Math.round(255 - (light[i] / 255) * 40), i * 4, i * 4 + 3);
		out[i * 4 + 3] = seen ? data[i * 4 + 3] : 0;
	};
	// 0 is outside, 1 is dark and 2 is light.
	const tone = Uint8Array.from(light, (l, i) => (data[i * 4 + 3] < 128 ? 0 : apart < APART || l <= edge ? 1 : 2));
	const { part, count } = parts(tone, w, h);
	const beside = Array.from({ length: count }, () => ({ open: 0, others: new Map<number, number>(), sharp: 0, shared: 0 }));
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const i = y * w + x;
			if (!tone[i]) continue;
			const mine = beside[part[i]];
			for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
				const [nx, ny] = [x + dx, y + dy];
				const n = nx < 0 || ny < 0 || nx >= w || ny >= h ? -1 : ny * w + nx;
				if (n < 0 || !tone[n]) mine.open++;
				else if (part[n] !== part[i]) {
					mine.others.set(part[n], (mine.others.get(part[n]) ?? 0) + 1);
					mine.shared++;
					// A shine or a shadow changes slowly, and isn't a letter.
					const [a, b] = [pixel(x - dx, y - dy), pixel(nx + dx, ny + dy)];
					if (Math.abs((a ?? light[i]) - (b ?? light[n])) > apart * 0.45) mine.sharp++;
				}
			}
		}
	function pixel(x: number, y: number): number | null {
		return x < 0 || y < 0 || x >= w || y >= h || !tone[y * w + x] ? null : light[y * w + x];
	}
	const held = beside.map((b) => b.shared > 0 && b.open < 0.15 * (b.open + b.shared) && b.sharp > b.shared * 0.5);
	// From the outside in: a hole in something that is seen, and something seen in a hole.
	const seen = new Map<number, boolean>();
	let next = beside.flatMap((_, p) => (held[p] ? [] : [p]));
	for (const p of next) seen.set(p, true);
	while (next.length) {
		const more: number[] = [];
		for (const p of next) for (const o of beside[p].others.keys()) if (!seen.has(o)) seen.set(o, !seen.get(p)), more.push(o);
		next = more;
	}
	let [left, holes] = [0, 0];
	for (let i = 0; i < size; i++) {
		if (!tone[i]) { if (data[i * 4 + 3]) draw(i, true); continue; }
		const yes = seen.get(part[i]) ?? true;
		draw(i, yes);
		if (yes) left++;
		else holes++;
	}
	// A full rectangle says nothing.
	if (left > size * 0.94 && !holes) return null;
	return sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

/** Where dark ends and light begins, after Otsu, and how far apart the two are. */
function halves(levels: Uint32Array, all: number): { edge: number; apart: number } {
	const sum = levels.reduce((s, n, l) => s + n * l, 0);
	let [best, edge, apart, count, dark] = [-1, 0, 0, 0, 0];
	for (let l = 0; l < 255; l++) {
		count += levels[l];
		dark += levels[l] * l;
		if (!count || count === all) continue;
		const gap = (sum - dark) / (all - count) - dark / count;
		const between = count * (all - count) * gap * gap;
		if (between > best) [best, edge, apart] = [between, l, gap];
	}
	return { edge, apart };
}

/** Which pixels of the same tone belong together. */
function parts(tone: Uint8Array, w: number, h: number): { part: Int32Array; count: number } {
	const part = new Int32Array(tone.length).fill(-1);
	const stack: number[] = [];
	let count = 0;
	for (let start = 0; start < tone.length; start++) {
		if (!tone[start] || part[start] >= 0) continue;
		part[start] = count;
		stack.push(start);
		while (stack.length) {
			const i = stack.pop()!;
			const x = i % w;
			for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
				if (n >= 0 && n < w * h && part[n] < 0 && tone[n] === tone[i]) (part[n] = count), stack.push(n);
		}
		count++;
	}
	return { part, count };
}
