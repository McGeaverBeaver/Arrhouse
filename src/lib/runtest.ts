import { BURST, SECONDS, STEADY, STEP, type Measured } from './streaming.js';

/** The streaming test, as it runs in someone's browser. */

export interface Place { name: string; url: string }
export interface Found { name: string; ok: boolean }
export interface Progress { stage: string; done: number }
export interface Ran { measured: Measured; found: Found[]; direct: boolean }

/** For when there's no point in going on. The message is for whoever is testing. */
export class TestError extends Error {}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((done) => {
	const t = setTimeout(done, ms);
	signal.addEventListener('abort', () => (clearTimeout(t), done()), { once: true });
});

/** Whether a service answers this device. The page isn't allowed to see what it says, but does learn that it says something. */
async function reach({ name, url }: Place, signal: AbortSignal): Promise<Found> {
	// One that sends browsers on, such as to a sign-in page elsewhere, is stopped by this page's own security policy. It did answer, or there would be nothing to stop.
	let sentOn = false;
	const blocked = (e: SecurityPolicyViolationEvent) => {
		if (URL.parse(e.blockedURI)?.origin === new URL(url).origin) sentOn = true;
	};
	document.addEventListener('securitypolicyviolation', blocked);
	try {
		// The browser may first ask the person about devices on their network, so this takes its time.
		await fetch(url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) });
		return { name, ok: true };
	} catch {
		// The word about that can come a moment later.
		await wait(50, signal);
		return { name, ok: sentOn };
	} finally {
		document.removeEventListener('securitypolicyviolation', blocked);
	}
}

async function ping(base: string, ticket: string, signal: AbortSignal): Promise<number> {
	const from = performance.now();
	const r = await fetch(`${base}/test/ping?ticket=${ticket}`, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
	await r.arrayBuffer();
	if (!r.ok) throw new Error(String(r.status));
	return performance.now() - from;
}

/** Reads one part, and notes in every step how much came. */
async function read(base: string, ticket: string, part: 'burst' | 'steady', most: number, signal: AbortSignal, began: () => void): Promise<{ steps: number[]; wait: number }> {
	const stop = new AbortController();
	const both = AbortSignal.any([signal, stop.signal]);
	const asked = performance.now();
	const bytes: number[] = [];
	let first = 0;
	let last = 0;
	// Also when nothing at all comes anymore.
	const timer = setTimeout(() => stop.abort(), most + 4000);
	try {
		const response = await fetch(`${base}/test/data?part=${part}&ticket=${ticket}`, { cache: 'no-store', credentials: 'omit', signal: both });
		if (!response.ok || !response.body) throw new Error(String(response.status));
		const from = response.body.getReader();
		for (;;) {
			const { done, value } = await from.read();
			const now = performance.now();
			if (done) break;
			if (!first) {
				first = now;
				began();
			}
			last = now - first;
			if (last >= most) break;
			const i = Math.floor(last / STEP);
			bytes[i] = (bytes[i] ?? 0) + value.length;
		}
	} catch (error) {
		// What came until then still counts. Without any of it there's nothing to go by.
		if (signal.aborted || !first) throw error;
		if (stop.signal.aborted) last = most;
	} finally {
		clearTimeout(timer);
		stop.abort();
	}
	// The last step was cut short, so it only counts when there is nothing else.
	const whole = Math.floor(Math.min(last, most) / STEP);
	const steps = whole ? Array.from({ length: whole }, (_, i) => ((bytes[i] ?? 0) * 8) / (STEP * 1000)) : [((bytes[0] ?? 0) * 8) / (Math.max(last, 1) * 1000)];
	return { steps, wait: first - asked };
}

export async function runTest(ticket: string, direct: string, places: Place[], tell: (p: Progress) => void, signal: AbortSignal): Promise<Ran> {
	const total = SECONDS * 1000;
	let from = 0;
	let since = performance.now();
	let stage = 'Checking that everything answers';
	const show = () => tell({ stage, done: Math.min(0.99, (from + performance.now() - since) / total) });
	/** Goes on from where this part belongs, also when the one before was done sooner. */
	const enter = (name: string, at: number) => {
		stage = name;
		from = Math.max(at, 0);
		since = performance.now();
		show();
	};
	show();
	const clock = setInterval(show, 100);
	try {
		const found = Promise.all(places.map((p) => reach(p, signal)));
		// The data goes over the address that skips the proxy, if there is one and this device can reach it.
		let base = '';
		if (direct) base = await ping(direct, ticket, signal).then(() => direct, () => '');
		const idle: number[] = [];
		for (let i = 0; i < 9; i++) {
			idle.push(await ping(base, ticket, signal));
			await wait(60, signal);
		}
		// The first one also had to set up the connection. And whoever is asked by the browser about their network gets the time to answer.
		idle.shift();
		await Promise.race([found, wait(15_000, signal)]);

		const busy: number[] = [];
		let streaming = false;
		let over = false;
		const pings = (async () => {
			while (!over && !signal.aborted) {
				await wait(350, signal);
				if (streaming) await ping(base, ticket, signal).then((ms) => streaming && busy.push(ms), () => {});
			}
		})();
		enter('Playing a test movie in HD', total - BURST.ms - STEADY.ms - 500);
		const burst = await read(base, ticket, 'burst', BURST.ms, signal, () => (streaming = true));
		streaming = false;
		enter('Playing a test movie in 4K', total - STEADY.ms - 300);
		const steady = await read(base, ticket, 'steady', STEADY.ms, signal, () => (streaming = true)).catch((error) => {
			if (signal.aborted) throw error;
			// It worked a moment ago and now nothing comes. That is what a movie would run into as well.
			return { steps: Array<number>(STEADY.ms / STEP).fill(0), wait: 0 };
		});
		over = true;
		streaming = false;
		await pings;
		return { measured: { burst: burst.steps, steady: steady.steps, wait: burst.wait, idle, busy }, found: await found, direct: base !== '' };
	} catch (error) {
		if (signal.aborted) throw error;
		throw new TestError('The test lost its connection to this site. Check your internet, then try again.', { cause: error });
	} finally {
		clearInterval(clock);
	}
}

/** The demo has no server behind it to measure, so it acts one out. */
export async function pretend(places: Place[], tell: (p: Progress) => void, signal: AbortSignal): Promise<Ran> {
	const shown = 9000;
	const began = performance.now();
	for (;;) {
		const done = (performance.now() - began) / shown;
		if (done >= 1) break;
		tell({ stage: done < 0.2 ? 'Checking that everything answers' : done < 0.5 ? 'Playing a test movie in HD' : 'Playing a test movie in 4K', done });
		await wait(100, signal);
		signal.throwIfAborted();
	}
	const wave = (n: number) => Array.from({ length: n }, (_, i) => 64 + 9 * Math.sin(i * 0.9) + 5 * Math.sin(i * 2.3));
	return { measured: { burst: wave(20), steady: wave(36), wait: 60, idle: [17, 18, 19], busy: [38, 41, 44] }, found: places.map((p) => ({ name: p.name, ok: true })), direct: false };
}
