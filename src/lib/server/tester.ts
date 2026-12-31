import { randomBytes } from 'node:crypto';
import type { SessionUser } from '#lib/types.ts';
import type { Piece } from '#lib/fromplex.ts';
import { goodFacts, type Fact } from '#lib/plays.ts';
import { WHYS, type Place, type Way, type Why } from '#lib/runtest.ts';
import { BURST, RATINGS, SHOW, STEADY, STEADY_BYTES, type Outcome } from '#lib/streaming.ts';
import { db, getSetting, setSetting } from './db.js';
import { DEMO } from './env.js';
import { connection, mediaServer, serverName } from './services/connections.js';
import { explain } from './services/http.js';
import { plexHealth } from './services/plex-health.js';
import { plexFiles } from './services/plex-files.js';
import { plexWays, type PlexWay } from './services/plex-ways.js';
import { ago } from './text.js';

/** The streaming test: what it looks at, who may run it when, the data it sends, and how it went. */

/** In the demo nothing is really sent. */
export const PRETEND = DEMO;

// ---- What an admin sets.

/** `url` is only scheme, name and port. People get to see the name alone. */
export interface Service { id: number; name: string; url: string; on: boolean }
export const MOST_SERVICES = 20;

export const testOn = () => getSetting('test_off') === '';
export const services = (): Service[] => (getSetting('test_services') ? (JSON.parse(getSetting('test_services')) as Service[]) : []);
export const saveServices = (list: Service[]) => setSetting('test_services', list.length ? JSON.stringify(list) : '');

const secureSite = () => (process.env.ORIGIN ?? '').startsWith('https:');
/** Only a name or an IP address. The rest of what an address may hold, such as ; or *, means something in a security policy. */
const HOST = /^(\[[\da-f:.]+\]|[a-z\d]([a-z\d.-]*[a-z\d])?)$/i;
/** Whether it is only scheme, name and port, so it can go into the security policy of a page. */
export function isBare(address: string): boolean {
	const url = URL.parse(address);
	return url !== null && /^https?:$/.test(url.protocol) && HOST.test(url.hostname) && url.hostname.length <= 253 && url.origin === address;
}
/** Turns what someone typed into an address a browser may ask from this site. A string says what is wrong with it. */
export function addressFrom(said: string, port: string): URL | string {
	const typed = /^[a-z][a-z\d+.-]*:\/\//i.test(said) ? said : `${secureSite() ? 'https' : 'http'}://${said}`;
	const url = URL.parse(typed);
	if (!url || !/^https?:$/.test(url.protocol) || !HOST.test(url.hostname) || url.hostname.length > 253 || url.username || url.password) return 'That isn’t an address. Use a name such as plex.example.com, or an IP address.';
	if (url.protocol === 'http:' && secureSite()) return 'It has to be an https:// address. This site uses HTTPS, and browsers block anything else from it.';
	if (port) {
		if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65_535) return 'A port is a number from 1 to 65535.';
		url.port = port;
	}
	return url;
}
export const portOf = (url: URL) => url.port || (url.protocol === 'https:' ? '443' : '80');

/** Asks an address from the server. Any answer will do, because every service has its own. Null when there is one, or else what is wrong. */
export async function answers(url: string): Promise<string | null> {
	try {
		const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
		await response.body?.cancel();
		return null;
	} catch (error) {
		return explain(error, new URL(url));
	}
}

// ---- Plex or Jellyfin itself, which is connected already, so nobody has to type its address.

/** Null when it isn't connected. A service that an admin added with the same name is one more way to it. */
export function ownServer(): { name: string; on: boolean } | null {
	return connection(mediaServer()) && { name: serverName(), on: getSetting('test_server_off') === '' };
}
export const turnServer = (on: boolean) => setSetting('test_server_off', on ? '' : '1');

/** Whether the server answers this site, which is next to it. Then a device that can't reach it has another problem. */
export async function serverRuns(): Promise<boolean> {
	const url = connection(mediaServer())?.url;
	return url !== undefined && (await answers(url)) === null;
}

/** How Plex itself is. Null with Jellyfin, when Plex is left out of the test, or when it doesn't say. */
export const health = async () => (mediaServer() === 'plex' && ownServer()?.on ? plexHealth() : null);

/** 'old' means that plex.tv is down and these came before, 'down' that there are none from before either, 'unlisted' a server it doesn't know, and 'http' an address that browsers don't ask from a site with HTTPS. */
export type WaysProblem = '' | 'old' | 'down' | 'unlisted' | 'http';
/** Addresses that Plex makes for itself, and plain IP addresses. Behind any other name can be a proxy, or a service such as Cloudflare. */
const isStraight = (url: string) => /(\.plex\.direct|^[\d.]+|\])$/.test(new URL(url).hostname);
/** What there is to download from Plex, for the speed. Nothing with Jellyfin, or when Plex is left out of the test. */
export const testFiles = async (): Promise<Piece[]> => (!PRETEND && mediaServer() === 'plex' && ownServer()?.on ? plexFiles() : []);
export async function serverWays(): Promise<{ ways: Way[]; problem: WaysProblem }> {
	const id = mediaServer();
	const ways: Way[] = [];
	const add = (address: string, kind: Way['kind']) => {
		const url = URL.parse(address)?.origin ?? '';
		if (isBare(url) && (url.startsWith('https:') || !secureSite()) && !ways.some((w) => w.url === url)) ways.push({ url, kind, ...(id === 'plex' && kind !== 'relay' && isStraight(url) && { straight: true }) });
	};
	const saved = connection(id)?.url ?? '';
	if (id === 'jellyfin') {
		add(getSetting('jellyfin_public') || saved, 'own');
		return { ways, problem: ways.length ? '' : 'http' };
	}
	const said = await plexWays();
	const kindOf = (w: PlexWay): Way['kind'] => (w.relay ? 'relay' : w.local ? 'home' : 'direct');
	// The same address can be there twice, and then it works from anywhere.
	for (const kind of ['direct', 'home', 'relay'] as const) for (const w of said?.ways ?? []) if (kindOf(w) === kind) add(w.uri, kind);
	add(saved, 'home');
	return { ways: ways.slice(0, 20), problem: !said ? 'down' : said.old ? 'old' : ways.length ? '' : 'unlisted' };
}

/** For the admin who wonders why a test didn't measure Plex. Says nothing about who it was, or any address. */
export function logWhy(why: unknown) {
	if (mediaServer() !== 'plex' || typeof why !== 'string' || !Object.hasOwn(WHYS, why)) return;
	void serverWays().then(({ ways }) => {
		const count = (kind: Way['kind']) => ways.filter((w) => w.kind === kind).length;
		console.log(`A streaming test went through this site: ${WHYS[why as Why]}. Plex has ${count('direct')} addresses for outside, ${ways.filter((w) => w.kind === 'direct' && w.straight).length} of them its own, ${count('home')} for at home and ${count('relay')} through its relay.`);
	});
}

/** Everything the test looks for. */
export async function places(): Promise<Place[]> {
	const own = ownServer();
	const isOwn = (s: Service) => s.name.toLowerCase() === own?.name.toLowerCase();
	const added = services().filter((s) => s.on);
	const ways: Way[] = [...added.filter(isOwn).map((s): Way => ({ url: s.url, kind: 'own' })), ...(own?.on ? (await serverWays()).ways : [])];
	return [
		...(own && ways.length ? [{ name: own.name, server: true, ways }] : []),
		...added.filter((s) => !isOwn(s)).map((s): Place => ({ name: s.name, ways: [{ url: s.url, kind: 'own' }] }))
	];
}
/** The addresses that the page with the test may ask, for its security policy. */
export const reaches = async () => (testOn() ? [...new Set((await places()).flatMap((p) => p.ways.map((w) => w.url)))].filter(isBare) : []);

// ---- Taking turns. Two tests at once could still tell something. More would only measure each other.

const AT_ONCE = 2;
/** A test takes less than this. A page that was closed gives its turn back by then. */
const TURN = 40_000;
/** For each person, because a test uses a lot of data. */
const EACH = 12;
const HOUR = 3_600_000;

interface Turn { user: string; until: number; left: Record<Part, number> }
export type Part = 'burst' | 'steady';
const turns = new Map<string, Turn>();
const runs: { user: string; at: number }[] = [];

const clean = (now: number) => {
	for (const [ticket, t] of turns) if (t.until <= now) turns.delete(ticket);
	while (runs.length && now - runs[0].at >= HOUR) runs.shift();
};
/** A ticket for one test, or why there is none yet. */
export function takeTurn(user: string, now = Date.now()): { ticket: string } | { wait: true } | { full: true } {
	clean(now);
	// Someone who starts again, or opens a second window, ends their own first.
	for (const [ticket, t] of turns) if (t.user === user) turns.delete(ticket);
	if (runs.filter((r) => r.user === user).length >= EACH) return { full: true };
	if (turns.size >= AT_ONCE) return { wait: true };
	const ticket = randomBytes(18).toString('base64url');
	turns.set(ticket, { user, until: now + TURN, left: { burst: 1, steady: 1 } });
	runs.push({ user, at: now });
	return { ticket };
}
export const hasTurn = (ticket: string, now = Date.now()) => (turns.get(ticket)?.until ?? 0) > now;
export function endTurn(ticket: string, user: string): boolean {
	const mine = turns.get(ticket)?.user === user;
	if (mine) turns.delete(ticket);
	return mine;
}

/** Random, so nothing on the way can make it smaller. */
let noise: Uint8Array | undefined;
const CHUNK = 65_536;

/** When the turn is over. */
export const endOf = (ticket: string) => turns.get(ticket)?.until ?? 0;

/** One part of the data, once for each ticket. Null when it was sent already, and in the demo, where browsers only act the test out. */
export function dataFor(ticket: string, part: Part): ReadableStream<Uint8Array> | null {
	const turn = turns.get(ticket);
	if (PRETEND || !turn || !hasTurn(ticket) || turn.left[part]-- < 1) return null;
	const all = (noise ??= randomBytes(4 * 1024 * 1024));
	const most = part === 'burst' ? BURST.bytes : STEADY_BYTES;
	const started = Date.now();
	const ends = started + (part === 'burst' ? BURST.ms : STEADY.ms) + 2000;
	let sent = 0;
	let stopped = false;
	return new ReadableStream<Uint8Array>({
		async pull(to) {
			if (part === 'steady') {
				// A little ahead of the pace, as a server that sends a movie in pieces is.
				const early = ((sent - CHUNK) * 8) / (STEADY.mbps * 1000) - (Date.now() - started);
				if (early > 0) await new Promise((done) => setTimeout(done, early));
			}
			if (stopped) return;
			if (sent >= most || Date.now() > ends || !turns.has(ticket)) return to.close();
			const from = sent % all.length;
			const size = Math.min(CHUNK, most - sent);
			to.enqueue(all.subarray(from, from + size));
			sent += size;
		},
		cancel() {
			stopped = true;
		}
	}, { highWaterMark: 0 });
}

// ---- How it went.

const KEPT = 200;
const between = (v: unknown, most: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= most;

/** What the browser says. It only ever shows up for admins and for that person, but still has to make sense. */
export function goodOutcome(v: unknown): Outcome | null {
	const o = v as Outcome;
	if (!o || typeof o !== 'object' || !Number.isInteger(o.level) || !RATINGS[o.level]) return null;
	if (![o.speed, o.slowest].every((n) => between(n, 1e6)) || ![o.idle, o.busy].every((n) => between(n, 60_000))) return null;
	return o;
}

export function saveResult(user: SessionUser, home: boolean, device: string, o: Outcome, missing: string[], relay: boolean, plex: boolean, facts: Fact[]) {
	const known = [serverName(), ...services().map((s) => s.name)];
	db.prepare('INSERT INTO tests (user_id, who, at, device, home, level, speed, slowest, idle, busy, missing, relay, plex, facts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
		.run(user.id, user.name, Date.now(), device, Number(home), o.level, o.speed, o.slowest, o.idle, o.busy, missing.filter((m) => known.includes(m)).join(', '), Number(relay), Number(plex), JSON.stringify(facts));
	db.prepare('DELETE FROM tests WHERE id NOT IN (SELECT id FROM tests ORDER BY id DESC LIMIT ?)').run(KEPT);
}

/** "Android phone" and the like. Only a rough idea, for whoever reads the list. */
export function deviceOf(agent: string): string {
	if (/SMART-TV|SmartTV|Tizen|Web0S|WebOS|AFT[A-Z]|BRAVIA|GoogleTV|Android TV/i.test(agent)) return 'TV';
	if (/iPhone/.test(agent)) return 'iPhone';
	if (/iPad/.test(agent)) return 'iPad';
	if (/Android/.test(agent)) return /Mobile/.test(agent) ? 'Android phone' : 'Android tablet';
	if (/Windows/.test(agent)) return 'Windows';
	if (/Macintosh/.test(agent)) return 'Mac';
	if (/CrOS/.test(agent)) return 'Chromebook';
	return /Linux/.test(agent) ? 'Linux' : 'Other device';
}

interface Row { id: number; who: string; at: number; device: string; home: number; level: number; speed: number; slowest: number; idle: number; busy: number; missing: string; relay: number; plex: number; facts: string }
/** One page of the list, newest first: everybody's, or that of one person. A page that isn't there anymore gives the last one. */
export function results(show: number = SHOW[0], page = 1, user: string | null = null) {
	const per = SHOW.find((n) => n === show) ?? SHOW[0];
	const { total } = db.prepare('SELECT COUNT(*) AS total FROM tests WHERE ? IS NULL OR user_id = ?').get(user, user) as { total: number };
	const at = Math.min(Math.max(1, Math.trunc(page) || 1), Math.max(1, Math.ceil(total / per)));
	const list = (db.prepare('SELECT * FROM tests WHERE ? IS NULL OR user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?').all(user, user, per, (at - 1) * per) as unknown as Row[]).map((r) => ({
		id: r.id, who: r.who, place: `${r.device}, ${r.home ? 'at home' : 'away'}`, when: ago(r.at), level: r.level, speed: r.speed, idle: r.idle, missing: r.missing, relay: r.relay === 1, plex: r.plex === 1, facts: goodFacts(JSON.parse(r.facts))
	}));
	return { list, total, show: per, page: at };
}
export type Results = ReturnType<typeof results>;

