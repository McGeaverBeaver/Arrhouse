import { BURST, STEADY, STEADY_BYTES, STEP } from './streaming.js';

/**
 * Measures the connection to Plex itself, from the browser. A page may not see what another server says, but the
 * browser does tell when an answer began and when all of it was in. With the size of the file, that is a speed. So this
 * downloads files that Plex gives to anyone, several at a time, and works out how much came in every step. They are
 * never run, and no token is sent.
 */

/** A file of Plex, and how many bytes it is. */
export interface Piece { path: string; size: number; picture?: boolean }
/** When a file came in. Without an end, it never did. */
export interface Came { from: number; to: number; bytes: number }

/** A browser has six connections to one server. The last one is for the response times. */
const AT_ONCE = 5;
/** Milliseconds one file should take at most, because what happens within one can't be seen. */
const SHORT = 400;
/** What is still on its way at the end gets this long. */
const AFTER = 2500;
const NOTHING = 5000;
const MOST_FAILED = 5;

/**
 * The largest file that comes in quickly enough at so many bytes per millisecond. `files` go from small to large, and
 * so does this: many connections let the first bit through faster than what follows.
 */
export const pick = (files: Piece[], pace: number, last = 0): Piece => files.findLast((f) => f.size <= pace * SHORT && f.size <= last * 6) ?? files[0];

/** Mbps in every step from the first byte until `until`. Between its begin and end, a file is taken to come in evenly. */
export function stepsOf(came: Came[], until: number): number[] {
	const first = Math.min(...came.map((c) => c.from));
	const whole = Math.floor((until - first) / STEP);
	// So fast that it was all over within one step.
	if (whole < 1) {
		const last = Math.max(...came.filter((c) => c.to < Infinity).map((c) => c.to), first + 1);
		return [(came.reduce((sum, c) => sum + (c.to < Infinity ? c.bytes : 0), 0) * 8) / (last - first) / 1000];
	}
	return Array.from({ length: whole }, (_, i) => {
		const start = first + i * STEP;
		let bytes = 0;
		for (const c of came) {
			const shared = Math.min(c.to, start + STEP) - Math.max(c.from, start);
			if (shared > 0 && c.to < Infinity) bytes += (c.bytes * shared) / (c.to - c.from);
		}
		return (bytes * 8) / (STEP * 1000);
	});
}

let asked = 0;
const ASK: RequestInit = { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' };
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Loads a picture that nobody gets to see. Works where a proxy's security header lets a page show pictures, but not ask anything. */
export const load = (href: string, signal: AbortSignal) => new Promise<void>((done, fail) => {
	const picture = new Image();
	const end = (then: () => void) => () => {
		signal.removeEventListener('abort', stop);
		picture.onload = picture.onerror = null;
		then();
	};
	const failed = end(() => fail(new Error('No picture')));
	const stop = () => (failed(), (picture.src = ''));
	if (signal.aborted) return failed();
	signal.addEventListener('abort', stop);
	picture.onload = end(done);
	picture.onerror = failed;
	picture.referrerPolicy = 'no-referrer';
	picture.src = href;
});
/** Never the same address twice, so nothing on the way answers with what it kept. */
export const fresh = (base: string, path: string) => new URL(`${base}${path}?test=${Date.now()}-${asked++}`).href;

/** `shown` when the browser may only load it as a picture. That sends cookies, and asking doesn't. */
export async function pingPlex(base: string, signal: AbortSignal, picture?: string, shown = false): Promise<number> {
	const from = performance.now();
	const most = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
	const href = fresh(base, picture ?? '/identity');
	await (shown ? load(href, most) : fetch(href, { ...ASK, signal: most }));
	return performance.now() - from;
}

/** With `rtt`, the files are loaded as pictures. Those don't tell when an answer began, so that is taken to be this many milliseconds after asking. */
export async function readPlex(base: string, files: Piece[], part: 'burst' | 'steady', signal: AbortSignal, began: () => void, rtt?: number): Promise<{ steps: number[]; wait: number }> {
	const [ms, bytes] = part === 'burst' ? [BURST.ms, BURST.bytes] : [STEADY.ms, STEADY_BYTES];
	const stop = new AbortController();
	const both = AbortSignal.any([signal, stop.signal]);
	const over = new Promise<number>((done) => both.addEventListener('abort', () => done(Infinity), { once: true }));
	const ends = new Map<string, (at: number) => void>();
	const watch = new PerformanceObserver((list) => {
		for (const e of list.getEntries()) ends.get(e.name)?.((e as PerformanceResourceTiming).responseEnd);
	});
	watch.observe({ type: 'resource' });
	const started = performance.now();
	const came: Came[] = [];
	/** Held on to, because a browser may drop an answer that nobody has anymore, while it still comes in. */
	const held = new Set<Response>();
	let sent = 0;
	/** Bytes per millisecond, of the last two. The slower one counts. */
	let paces = [0, 0];
	let until = started;
	let full = false;
	let first = 0;
	let failed = 0;

	async function one(file: Piece) {
		const href = fresh(base, file.path);
		const from = performance.now();
		const end = new Promise<number>((done) => ends.set(href, done));
		const c: Came = { from: from + (rtt ?? 0), to: Infinity, bytes: file.size };
		const start = () => {
			came.push(c);
			if (first) return;
			first = c.from;
			began();
		};
		let at: number;
		if (rtt === undefined) {
			const response = await fetch(href, { ...ASK, signal: both });
			held.add(response);
			c.from = performance.now();
			start();
			at = await Promise.race([end, over]);
			held.delete(response);
		} else {
			// One that is still on its way when the time is up has to count as well.
			const loaded = load(href, both).then(() => performance.now());
			if (first) start();
			const done = await loaded.catch((error) => {
				if (both.aborted) return Infinity;
				throw error;
			});
			// The exact time comes a moment later.
			at = done === Infinity ? done : await Promise.race([end, pause(300).then(() => done)]);
			if (!came.includes(c)) start();
		}
		ends.delete(href);
		if (at === Infinity) return;
		// The word that an answer began can come later than the answer.
		c.from = Math.min(c.from, Math.max(from, at - 1));
		// Without the wait for it to begin. Far from Plex that takes longer than a small file, and says nothing about the speed.
		paces = [paces[1], file.size / Math.max(at - c.from, 1)];
		// What comes in sooner than its turn at a steady pace had to wait for that, not for the connection.
		c.to = Math.max(at, c.from + 1, part === 'steady' ? c.from + (file.size * 8) / (STEADY.mbps * 1000) : 0);
	}
	async function worker() {
		let last = 0;
		while (!both.aborted && performance.now() - started < ms) {
			const file = pick(files, Math.min(...paces), last);
			last = file.size;
			if (sent + file.size > bytes) {
				full = true;
				break;
			}
			const early = part === 'steady' ? (sent * 8) / (STEADY.mbps * 1000) - (performance.now() - started) : 0;
			sent += file.size;
			if (early > 0) await pause(early);
			until = Math.max(until, performance.now());
			// On a phone a connection can break now and then.
			await one(file).catch((error) => {
				if (both.aborted || ++failed > MOST_FAILED) throw error;
			});
		}
	}
	const late = setTimeout(() => stop.abort(), ms + AFTER);
	const silent = setTimeout(() => first || stop.abort(), NOTHING);
	try {
		await Promise.allSettled(Array.from({ length: AT_ONCE }, worker));
	} finally {
		clearTimeout(late);
		clearTimeout(silent);
		stop.abort();
		watch.disconnect();
		performance.clearResourceTimings();
	}
	signal.throwIfAborted();
	if (!came.some((c) => c.to < Infinity)) throw new Error('Nothing came from Plex');
	// When everything was sent, that is where it ends. Otherwise the time was up, also when nothing came anymore.
	return { steps: stepsOf(came, full ? until : started + ms), wait: first - started };
}
