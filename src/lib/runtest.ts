import { fresh, load, pingPlex, readPlex, type Piece } from './fromplex.js';
import { BURST, SECONDS, STEADY, STEP, type Measured } from './streaming.js';

/** The streaming test, as it runs in someone's browser. */

/** 'home' only leads there from inside the house, or over a VPN into it. 'relay' is Plex's own detour for when nothing else works, which is slow. 'own' is an address that an admin typed, which can be any of these. */
export interface Way {
	url: string;
	kind: 'own' | 'direct' | 'home' | 'relay';
	/** Leads to Plex itself, with nothing in between that could keep its files or make them smaller. */
	straight?: boolean;
}
/** `server` is Plex or Jellyfin, which this site can look at from its own side as well. */
export interface Place { name: string; server?: boolean; ways: Way[] }
/** `how` is the way that worked. Without one, `runs` says whether the server does answer this site. */
export interface Found { name: string; ok: boolean; how?: Way['kind']; runs?: boolean; /** The browser wasn't allowed to look, so nobody knows. */ unsure?: boolean }
/** `pictures` when the browser may only load those from it. `straight` as in `Way`. */
interface Reached extends Found { url?: string; straight?: boolean; pictures?: boolean }
export interface Progress { stage: string; done: number }
/** `plex` is whether the numbers come straight from Plex, and not from this site. */
export interface Ran { measured: Measured; found: Found[]; plex: boolean; /** Why it couldn't be Plex, for the log. */ why?: Why }
/** What kept the test from measuring Plex. */
export const WHYS = {
	files: 'this site found nothing to download from Plex', blocked: 'a security header that your proxy adds keeps the browser away from Plex', none: 'no address of Plex answered the device', late: 'the device got no direct answer from Plex in time', relay: 'the device only got to Plex through its relay',
	ping: 'Plex answered at first, but then not in time', data: 'Plex answered, but no download came in'
} as const;
export type Why = keyof typeof WHYS;

/** For when there's no point in going on. The message is for whoever is testing. */
export class TestError extends Error {}
class NoPing extends Error {}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((done) => {
	const t = setTimeout(done, ms);
	signal.addEventListener('abort', () => (clearTimeout(t), done()), { once: true });
});

type Said = 'yes' | 'no' | 'blocked';

/** Whether the part of a policy that was in the way names this address. */
function allows({ originalPolicy, effectiveDirective }: SecurityPolicyViolationEvent, origin: string): boolean {
	const parts = originalPolicy.split(';').map((part) => part.trim().split(/\s+/));
	const part = parts.find(([name]) => name.toLowerCase() === effectiveDirective) ?? parts.find(([name]) => name.toLowerCase() === 'default-src');
	return part?.includes(origin) ?? false;
}

/** Runs `ask`, and says whether a security policy was in its way. */
async function asking(url: string, signal: AbortSignal, ask: () => Promise<unknown>): Promise<Said> {
	const { origin } = new URL(url);
	let sentOn = false;
	let blocked = false;
	const refused = (e: SecurityPolicyViolationEvent) => {
		if (URL.parse(e.blockedURI)?.origin !== origin) return;
		// The policy of this page allows the address itself. So then it answered, and sent the browser on to somewhere else, such as a sign-in page. A proxy can add a second policy that never let the browser ask, also when it names the address for something else.
		if (allows(e, origin)) sentOn = true;
		else blocked = true;
	};
	document.addEventListener('securitypolicyviolation', refused);
	try {
		await ask();
		return 'yes';
	} catch {
		// The word about that can come a moment later.
		await wait(50, signal);
		return sentOn ? 'yes' : blocked ? 'blocked' : 'no';
	} finally {
		document.removeEventListener('securitypolicyviolation', refused);
	}
}

/** Whether an address answers this device. The page isn't allowed to see what it says, but does learn that it says something. */
const answers = (url: string, most: number, signal: AbortSignal) =>
	// The browser may first ask the person about devices on their network, so this takes its time.
	asking(url, signal, () => fetch(url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.any([signal, AbortSignal.timeout(most)]) }));

/** Tries the ways to one service. `asks` is whether the browser may ask the person before it looks inside the house, and `picture` one that Plex has. */
async function reach({ name, server, ways }: Place, ticket: string, atHome: boolean, asks: boolean, signal: AbortSignal, picture?: string): Promise<Reached> {
	let pictures = false;
	let unsure = false;
	async function works(url: string, most: number): Promise<boolean> {
		const said = await answers(url, most, signal);
		if (said !== 'blocked') return said === 'yes';
		// Loading a picture sends cookies, and those of this site go to every port of the same host.
		if (new URL(url).hostname === location.hostname) {
			unsure = true;
			return false;
		}
		// Then a picture may still come through. Without one that is sure to be there, no picture says nothing.
		const shown = await asking(url, signal, () => load(fresh(url, picture ?? '/favicon.ico'), AbortSignal.any([signal, AbortSignal.timeout(most)])));
		if (shown === 'yes') pictures = true;
		else if (shown === 'blocked' || !picture) unsure = true;
		return shown === 'yes';
	}
	const any = (kinds: Way['kind'][], most: number, from = ways) =>
		Promise.any(from.filter((w) => kinds.includes(w.kind)).map(async (w) => {
			if (await works(w.url, most)) return w;
			throw new Error('No answer');
		})).catch(() => undefined);
	const others = ways.some((w) => w.kind === 'home' || w.kind === 'relay');
	// Addresses inside the house can make a browser ask the person for permission. Away from home that is only worth it when nothing else worked, such as over a VPN while the internet at home is down.
	// Without a question they are tried right away: many routers don't let a device at home use the outside address, and the site can't see that it is there.
	const inside = atHome || !asks;
	const outside = any(['own', 'direct'], others ? 5000 : 15_000);
	const relay = any(['relay'], 15_000);
	const home = inside ? any(['home'], atHome && asks ? 15_000 : 5000) : undefined;
	const first = home && (await Promise.any([outside, home].map(async (w) => (await w) ?? Promise.reject(new Error('No answer')))).catch(() => undefined));
	const way = first ?? (await outside) ?? (inside ? undefined : await any(['home'], 10_000)) ?? (await relay);
	if (way) {
		// One with a proxy in between was the quickest. Another one may still lead straight to Plex.
		const straight = way.straight || way.kind === 'relay' || !server ? way : await any(inside ? ['direct', 'home'] : ['direct'], 3000, ways.filter((w) => w.straight));
		return { name, ok: true, how: way.kind, url: (straight ?? way).url, straight: straight?.straight, pictures };
	}
	if (unsure) return { name, ok: false, unsure };
	if (!server) return { name, ok: false };
	const said = await fetch(`/test/server?ticket=${ticket}`, { cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) }).then((r) => (r.ok ? r.json() : null), () => null) as { runs: boolean } | null;
	return { name, ok: false, runs: said?.runs };
}

/** Whether the browser may be asking the person right now if this site may look on their network. Only some browsers do, and each has a name of its own for it. */
async function mayAsk(): Promise<boolean> {
	const states = await Promise.all(['local-network-access', 'local-network'].map((name) => navigator.permissions?.query({ name: name as PermissionName }).then((p) => p.state, () => '')));
	return states.includes('prompt');
}

async function ping(ticket: string, signal: AbortSignal): Promise<number> {
	const from = performance.now();
	const r = await fetch(`/test/ping?ticket=${ticket}`, { cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
	await r.arrayBuffer();
	if (!r.ok) throw new Error(String(r.status));
	return performance.now() - from;
}

/** Reads one part, and notes in every step how much came. */
async function read(ticket: string, part: 'burst' | 'steady', most: number, signal: AbortSignal, began: () => void): Promise<{ steps: number[]; wait: number }> {
	const stop = new AbortController();
	const both = AbortSignal.any([signal, stop.signal]);
	const asked = performance.now();
	const bytes: number[] = [];
	let first = 0;
	let last = 0;
	// Also when nothing at all comes anymore.
	const timer = setTimeout(() => stop.abort(), most + 4000);
	try {
		const response = await fetch(`/test/data?part=${part}&ticket=${ticket}`, { cache: 'no-store', signal: both });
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

/** What is measured: this site, or Plex. */
interface Source {
	ping(): Promise<number>;
	read(part: 'burst' | 'steady', began: () => void): Promise<{ steps: number[]; wait: number }>;
}

export async function runTest(ticket: string, files: Piece[], places: Place[], atHome: boolean, tell: (p: Progress) => void, signal: AbortSignal): Promise<Ran> {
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
		const asks = await mayAsk();
		const small = files.find((f) => f.picture)?.path;
		const reached = places.map((p) => reach(p, ticket, atHome, asks, signal, p.server ? small : undefined));
		const found = Promise.all(reached);
		// A service that doesn't answer isn't waited for, but whoever is asked by the browser about their network gets the time for that. Plex gets a little more, because movies come from there.
		const patience = asks ? 12_000 : 2000;
		const wanted = places[0]?.server;
		const plex = files.length && wanted ? await Promise.race([reached[0], wait(12_000, signal).then(() => undefined)]) : undefined;
		// Through a proxy only pictures count, because it could make other files smaller.
		const usable = plex?.pictures || !plex?.straight ? files.filter((f) => f.picture && f.size > 9000) : files.filter((f) => !f.picture);
		let why: Why | undefined = plex?.unsure ? 'blocked' : !files.length ? 'files' : !plex ? 'late' : !plex.ok ? 'none' : plex.how === 'relay' ? 'relay' : usable.length ? undefined : 'files';
		await Promise.race([found, wait(patience, signal)]);

		/** What was measured doesn't wait long for a service that hangs. */
		const late = () => Promise.all(reached.map((r, i) => Promise.race([r, wait(3000, signal).then((): Found => ({ name: places[i].name, ok: false }))])));

		if (plex?.url && !why) {
			const { url, pictures } = plex;
			let quickest = Infinity;
			/** A picture tells the time best, and otherwise anything else will do. */
			let shown = small;
			const source: Source = {
				async ping() {
					const ms = await pingPlex(url, signal, shown, pictures).catch((error) => {
						if (!pictures) shown = undefined;
						throw error;
					});
					quickest = Math.min(quickest, ms);
					return ms;
				},
				read: (part, began) => readPlex(url, usable, part, signal, began, pictures ? quickest : undefined)
			};
			try {
				return { measured: await measure(source), found: await late(), plex: true };
			} catch (error) {
				if (signal.aborted) throw error;
				why = error instanceof NoPing ? 'ping' : 'data';
				// It answered, but gave nothing to measure. Then it's the way of this site after all.
			}
		}
		return { measured: await measure({ ping: () => ping(ticket, signal), read: (part, began) => read(ticket, part, part === 'burst' ? BURST.ms : STEADY.ms, signal, began) }), found: await late(), plex: false, ...(wanted && { why }) };
	} catch (error) {
		if (signal.aborted) throw error;
		throw new TestError('The test lost its connection to this site. Check your internet, then try again.', { cause: error });
	} finally {
		clearInterval(clock);
	}

	async function measure(from: Source): Promise<Measured> {
		const idle: number[] = [];
		// On a phone one can get lost now and then.
		let lost = 0;
		for (let i = 0; i < 9; i++) {
			try {
				idle.push(await from.ping());
			} catch (error) {
				if (signal.aborted || ++lost > 2) throw new NoPing('No answer', { cause: error });
			}
			await wait(60, signal);
		}
		// The first one may also have had to set up the connection.
		idle.shift();
		const busy: number[] = [];
		let streaming = false;
		let over = false;
		const pings = (async () => {
			while (!over && !signal.aborted) {
				await wait(350, signal);
				if (streaming) await from.ping().then((ms) => streaming && busy.push(ms), () => {});
			}
		})();
		try {
			enter('Playing a test movie in HD', total - BURST.ms - STEADY.ms - 500);
			const burst = await from.read('burst', () => (streaming = true));
			streaming = false;
			enter('Playing a test movie in 4K', total - STEADY.ms - 300);
			const steady = await from.read('steady', () => (streaming = true)).catch((error) => {
				if (signal.aborted) throw error;
				// It worked a moment ago and now nothing comes. That is what a movie would run into as well.
				return { steps: Array<number>(STEADY.ms / STEP).fill(0) };
			});
			return { burst: burst.steps, steady: steady.steps, wait: burst.wait, idle, busy };
		} finally {
			over = true;
			streaming = false;
			await pings;
		}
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
	return { measured: { burst: wave(20), steady: wave(36), wait: 60, idle: [17, 18, 19], busy: [38, 41, 44] }, found: places.map((p) => ({ name: p.name, ok: true, how: p.server ? 'home' : 'own' })), plex: places.some((p) => p.server) };
}
