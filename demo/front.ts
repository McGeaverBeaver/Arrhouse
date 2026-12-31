import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { APPS, codeFor, DOMAIN, keyFor, PEOPLE, PLACES, SIGN_IN } from './world.ts';

/**
 * The public demo at arrhouse.app. Every visitor gets a copy of the app of their own, in a thread of its own, with made-up
 * services behind it (world.ts). What they change is theirs alone, and is gone a while after they leave.
 *
 * Nothing here uses CONFIG_DIR, no thread can connect to anything (visitor.ts), and no real address or key is known.
 */

const ORIGIN = `https://${DOMAIN}`;
const MINUTE = 60_000;
/** Each takes about 45 MB of memory. */
const MOST = Number(process.env.DEMO_MOST ?? 16);
/** Of one address. A household or an office can share one. */
const MOST_EACH = 6;
const LEAVES_AFTER = 10 * MINUTE;
/** With no room left, someone who did nothing for this long makes place. */
const GIVES_WAY = 2 * MINUTE;
const BIGGEST = 3_000_000;
/** Of an answer. They are kept in memory until the visitor has them, and nothing in the demo comes near this. */
const BIGGEST_ANSWER = 8_000_000;
const [ADMIN, OTHER] = PEOPLE;

const config = resolve(process.env.CONFIG_DIR || '/config');
if (existsSync(join(config, 'home.db'))) {
	console.error(`ORIGIN is the address of the public demo, but ${config} holds a real site. The demo won't start next to it. Set ORIGIN to your own address, or give the demo an empty folder.`);
	process.exit(1);
}

const root = join(tmpdir(), `arrhouse-demo-${process.env.PORT || 80}`);
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { mode: 0o700 });

type Jar = Map<string, string>;
interface Answer { status: number; headers: IncomingHttpHeaders; body: Buffer }

// ---- One running copy of the app.

let count = 0;
class Copy {
	readonly folder = join(root, String(++count));
	readonly socket = join(root, `${count}.sock`);
	jar: Jar = new Map();
	who = ADMIN.name;
	seen = Date.now();
	address = '';
	ended = false;
	log = '';
	readonly ready: Promise<void>;
	private readonly worker: Worker;

	/** Nobody is signed in to it yet. */
	constructor(from?: { folder: string }) {
		if (from) cpSync(from.folder, this.folder, { recursive: true });
		else mkdirSync(this.folder);
		this.worker = new Worker(new URL('visitor.ts', import.meta.url), {
			env: { NODE_ENV: 'production', ARRHOUSE_DEMO: 'true', ORIGIN, OWNER: ADMIN.email, CONFIG_DIR: this.folder, SOCKET_PATH: this.socket, PICTURE_CACHE_MB: '20' },
			stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 160 }
		});
		// Only what it says at first matters: the code for the first setup, or why it didn't start.
		for (const s of [this.worker.stdout, this.worker.stderr]) s.on('data', (d) => void (this.log.length < 20_000 && (this.log += d)));
		this.ready = new Promise((done, failed) => {
			this.worker.on('message', (said) => (said === 'heard' ? this.waiting.shift()?.() : done()));
			this.worker.on('error', (error) => (console.error('A copy of the demo stopped:', error), failed(error)));
			this.worker.on('exit', () => (this.end(), failed(new Error(`A copy of the demo ended early.\n${this.log}`))));
		});
		this.ready.catch(() => {});
	}

	private waiting: (() => void)[] = [];
	/** Done once the copy has heard it. What is asked after that could otherwise get there first. */
	tell(message: { begin?: true; as?: string }): Promise<void> {
		if (this.ended) return Promise.resolve();
		this.worker.postMessage(message);
		return new Promise((done) => this.waiting.push(done));
	}

	async end() {
		if (this.ended) return;
		this.ended = true;
		for (const done of this.waiting.splice(0)) done();
		await this.worker.terminate();
		rmSync(this.folder, { recursive: true, force: true });
		rmSync(this.socket, { force: true });
	}

	/** Asks this copy something as its visitor, and keeps the cookies here. The browser never gets them. */
	async ask(method: string, path: string, headers: IncomingHttpHeaders = {}, body?: Buffer, jar = this.jar): Promise<Answer> {
		await this.ready;
		const { host: _, connection: __, 'transfer-encoding': ___, 'content-length': ____, ...rest } = headers;
		const answer = await new Promise<Answer>((done, failed) => {
			const on = request({ socketPath: this.socket, method, path, headers: { ...rest, host: 'arrhouse.app', 'cf-connecting-ip': '192.0.2.1', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-length': body.length } : {}) } }, (r) => {
				const parts: Buffer[] = [];
				let size = 0;
				r.on('data', (d: Buffer) => {
					if ((size += d.length) > BIGGEST_ANSWER) r.destroy(new Error(`The answer to ${path.split('?')[0]} is too big for the demo`));
					else parts.push(d);
				}).on('error', failed).on('end', () => done({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(parts) }));
			});
			on.setTimeout(30_000, () => on.destroy(new Error('The demo took too long'))).on('error', failed).end(body);
		});
		for (const c of answer.headers['set-cookie'] ?? []) {
			const [, name, value] = c.match(/^([^=]+)=([^;]*)/)!;
			if (/max-age=0/i.test(c)) jar.delete(name);
			else jar.set(name, value);
		}
		delete answer.headers['set-cookie'];
		if (answer.headers.location) answer.headers.location = await this.inside(answer.headers.location);
		return answer;
	}

	/** Where a redirect goes instead of leaving the demo. The pages of Plex and the sign-in provider agree at once. */
	private async inside(location: string): Promise<string> {
		const to = new URL(location, ORIGIN);
		if (to.origin === new URL(SIGN_IN).origin) {
			const state = to.searchParams.get('state') ?? '';
			const person = PEOPLE.find((p) => p.name === this.who)!;
			const said: Record<string, string> = to.searchParams.get('prompt') === 'none' ? { error: 'login_required' } : { code: codeFor(person.sub, to.searchParams.get('nonce') ?? '') };
			return `/auth/callback?${new URLSearchParams({ ...said, state })}`;
		}
		if (to.hostname === 'app.plex.tv') {
			await this.tell({ as: this.who });
			const back = URL.parse(new URLSearchParams(to.hash.replace(/^#\?/, '')).get('forwardUrl') ?? '');
			return back?.origin === ORIGIN ? back.pathname + back.search : '/';
		}
		return to.origin === ORIGIN ? to.pathname + to.search + to.hash : '/';
	}

	/** Looks at everything once, so the first visitor doesn't see numbers change. */
	async warm(jar: Jar) {
		await this.ask('GET', '/activity', { accept: 'text/html' }, undefined, new Map(jar));
		return this;
	}

	/** Follows redirects, as a browser does. */
	async open(path: string): Promise<Answer> {
		for (let i = 0; i < 10; i++) {
			const answer = await this.ask('GET', path, { accept: 'text/html' });
			if (!answer.headers.location) return answer;
			path = answer.headers.location;
		}
		throw new Error(`The demo goes round in circles at ${path}`);
	}

	async fill(path: string, fields: Record<string, string>) {
		const answer = await this.ask('POST', path, { origin: ORIGIN, accept: 'application/json', 'x-sveltekit-action': 'true', 'content-type': 'application/x-www-form-urlencoded' }, Buffer.from(new URLSearchParams(fields).toString()));
		const said = answer.body.toString();
		if (answer.status >= 400 || /"type":"(failure|error)"/.test(said)) throw new Error(`The demo could not be set up at ${path}: ${answer.status} ${said.slice(0, 300)}`);
	}

	/** Lets somebody else use this copy, signed in with the house account. */
	async become(name: string) {
		this.who = name;
		this.jar.clear();
		await this.open('/auth/login?with=authentik');
	}
}

// ---- The house everyone starts with. It is set up through the app's own pages, like a real one.

async function furnish(): Promise<{ folder: string; jar: Jar }> {
	const first = new Copy();
	const folder = join(root, `house-${count}`);
	try {
		return { folder, jar: await fillHouse(first, folder) };
	} catch (error) {
		rmSync(folder, { recursive: true, force: true });
		throw error;
	} finally {
		// Also when it went wrong, or it would stay in memory.
		await first.end();
	}
}

async function fillHouse(first: Copy, folder: string): Promise<Jar> {
	await first.ready;
	const code = first.log.match(/(?:[A-Z0-9]{4}-){3}[A-Z0-9]{4}/)?.[0] ?? '';
	await first.fill('/auth/local', { code });
	for (const [id, url] of Object.entries(PLACES)) await first.fill('/manage?/save', { id, url, key: keyFor(id), ...(id === 'opnsense' && { secret: 'demo', speed: '200' }) });
	for (const a of APPS) await first.fill('/manage/apps?/save', { id: '0', name: a.name, url: `https://${a.site}.${DOMAIN}/`, who: 'everyone', description: a.about, group: a.group });
	for (const [name, port] of [['Photos', ''], ['Files', '']]) await first.fill('/manage/test?/save', { name, host: `${name.toLowerCase()}.${DOMAIN}`, port });
	await first.fill('/manage/sign-in?/save', { issuer: SIGN_IN, clientId: 'arrhouse', secret: 'demo', 'groups-viewer': 'friends', 'groups-family': 'family', 'groups-admin': 'admins' });
	await first.become(ADMIN.name);
	await first.fill('/manage/appearance?/save', { name: 'Arrhouse', accent: '#ff8b66', welcome: 'on', line: 'on', tagline: 'All your arrs. One front door.', hinted: 'on', hint: 'This is a demo, and both sign-ins are only a simulation. Press either one to come in. You don’t need an account.', backdrop: '', posters: 'on' });
	// Answers when the posters are there, and then every copy has them from the start.
	await first.open('/manage/appearance/posters');
	await first.fill('/manage/sign-in?/ways', { way: 'server', on: '1' });
	await first.fill('/settings/home?/order', { order: 'requests,week,episodes,movies,forYou,popular,watched,tv', for: 'everyone' });
	// Everyone has used both ways in, so either button on the sign-in page leads to the same person.
	for (const p of PEOPLE.toReversed()) {
		if (p.sub) await first.become(p.name);
		else first.jar.clear();
		first.who = p.name;
		await first.open(`/auth/login?with=plex${p.sub ? '&join' : ''}`);
	}
	await first.open('/');
	const jar = new Map(first.jar);
	// The database is still in use there, so it is copied by itself, as it is at one moment.
	cpSync(first.folder, folder, { recursive: true, filter: (from) => !from.includes('home.db') });
	const db = new DatabaseSync(join(first.folder, 'home.db'));
	db.prepare('VACUUM INTO ?').run(join(folder, 'home.db'));
	const apart = db.prepare("SELECT name FROM users WHERE plex_id = '' AND id NOT LIKE 'plex:%'").all();
	db.close();
	if (apart.length) throw new Error(`The demo could not connect the Plex account of ${apart.map((p) => p.name).join(', ')}`);
	rmSync(join(folder, 'cache'), { recursive: true, force: true });
	liveIn(join(folder, 'home.db'));
	return jar;
}

const HISTORY: [hoursAgo: number, who: string, what: string][] = [
	[26, ADMIN.name, 'Approved the request for The Whale Choir by Dana Reed'], [31, ADMIN.name, 'Added the app House rules'], [40, ADMIN.name, 'Approved the request for Saltwater Road by Sam Ellis'], [52, 'Nina Park', 'Signed in with Plex for the first time'],
	[75, ADMIN.name, 'Declined the request for Uphill Both Ways by Jo Winters'], [98, ADMIN.name, 'Arranged the Apps page people start with'], [122, 'Jo Winters', 'Signed in with Plex for the first time'], [170, ADMIN.name, 'Changed the appearance'],
	[171, ADMIN.name, 'Turned signing in with Plex on'], [172, ADMIN.name, 'Finished setting up the site']
];
const TESTS: [hoursAgo: number, who: string, device: string, home: number, level: number, speed: number, slowest: number, idle: number][] = [
	[3, 'Dana Reed', 'iPhone', 0, 4, 212, 168, 9], [6, 'Sam Ellis', 'TV', 1, 3, 64, 48, 18], [29, 'Jo Winters', 'Windows', 0, 0, 1.6, 0.4, 120]
];
/** Everything was set up a moment ago. This makes it look like people have been here for a while. */
function liveIn(file: string) {
	const db = new DatabaseSync(file);
	db.exec('DELETE FROM audit');
	for (const [hours, who, what] of HISTORY.toReversed()) db.prepare('INSERT INTO audit (at, who, action) VALUES (?, ?, ?)').run(Date.now() - hours * 60 * MINUTE, who, what);
	for (const [hours, who, device, home, level, speed, slowest, idle] of TESTS.toReversed()) db.prepare("INSERT INTO tests (user_id, who, at, device, home, level, speed, slowest, idle, busy, missing) VALUES ('', ?, ?, ?, ?, ?, ?, ?, ?, ?, '')").run(who, Date.now() - hours * 60 * MINUTE, device, home, level, speed, slowest, idle, idle * 2);
	// The disk was a bit emptier three months ago.
	db.prepare("INSERT INTO storage (day, disk, used) VALUES (?, 'radarr /data/movies', ?)").run(new Date(Date.now() - 88 * 24 * 60 * MINUTE).toLocaleDateString('sv-SE'), 745e9);
	for (const [i, p] of PEOPLE.entries()) if (i) db.prepare('UPDATE users SET last_seen = ?, signed_in = ? WHERE name = ?').run(Date.now() - [0, 0.7, 5, 28, 74][i] * 60 * MINUTE, Date.now() - i * 50 * 60 * MINUTE, p.name);
	db.close();
}

let house: { folder: string; jar: Jar };
/** Shows the sign-in page and the pictures to everyone, and the rest to who finds no room. Nobody can change anything in it. */
let lobby: Copy;
/** Started already, so the next visitor doesn't have to wait. */
let spare: Copy;
const visitors = new Map<string, Copy>();

/** Now and then everything is made again, because "yesterday" and "tonight" move on. */
async function refresh() {
	const next = await furnish();
	const [hall, fresh] = [new Copy(next), new Copy(next)];
	hall.jar = new Map(next.jar);
	try {
		await Promise.all([hall.warm(next.jar), fresh.warm(next.jar)]);
	} catch (error) {
		await Promise.all([hall.end(), fresh.end()]);
		rmSync(next.folder, { recursive: true, force: true });
		throw error;
	}
	const old = [house?.folder, lobby, spare] as const;
	[house, lobby, spare] = [next, hall, fresh];
	if (old[0]) rmSync(old[0], { recursive: true, force: true });
	setTimeout(() => (old[1]?.end(), old[2] && ![...visitors.values()].includes(old[2]) && old[2].end()), MINUTE).unref();
}

/** The copy of this visitor. Nothing when there is no room at the moment. */
function copyFor(id: string, address: string): Copy | null {
	const known = visitors.get(id);
	if (known && !known.ended) return known;
	visitors.delete(id);
	const here = [...visitors].filter(([, c]) => c.address === address);
	const crowd = here.length >= MOST_EACH ? here : visitors.size >= MOST ? [...visitors] : null;
	if (crowd) {
		const [last, idle] = crowd.reduce((a, b) => (b[1].seen < a[1].seen ? b : a));
		if (Date.now() - idle.seen < GIVES_WAY) return null;
		visitors.delete(last);
		void idle.end();
	}
	const mine = spare.ended ? new Copy(house) : spare;
	spare = new Copy(house);
	spare.warm(house.jar).catch(() => {});
	mine.address = address;
	void mine.tell({ begin: true });
	visitors.set(id, mine);
	return mine;
}

setInterval(() => {
	for (const [id, c] of visitors)
		if (c.ended || Date.now() - c.seen > LEAVES_AFTER) {
			visitors.delete(id);
			void c.end();
		}
}, MINUTE).unref();
setInterval(() => void refresh().catch((error) => console.error('The demo could not be made again:', error)), 60 * MINUTE).unref();

// ---- For search engines and links that are shared. Only the front page is meant to be found.

/** The pictures of the front page (src/lib/DemoFront.svelte). */
const FRONT = new URL('front/', import.meta.url);
const pictures = new Map(readdirSync(FRONT).map((name) => [`/front/${name}`, readFileSync(new URL(name, FRONT))]));
const KINDS: Record<string, string> = { jpg: 'image/jpeg', webp: 'image/webp', png: 'image/png', ico: 'image/x-icon' };
/** Starting a sign-in takes up a copy, so that stays closed. */
const ROBOTS = `User-agent: *
Allow: /$
Allow: /?
Allow: /sitemap.xml
Allow: /auth/choose
Allow: /front/
Allow: /wall/
Allow: /_app/
Allow: /app-icon/
Allow: /arrhouse
Allow: /manifest.webmanifest
Allow: /favicon.ico
Disallow: /

Sitemap: ${ORIGIN}/sitemap.xml
`;
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${ORIGIN}/</loc></url></urlset>
`;

// ---- What browsers talk to.

const text = (res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8') => res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(body);
/** An answer to a form that the app shows as a message under it. */
const refuse = (res: ServerResponse, message: string, id = '') => text(res, 200, JSON.stringify({ type: 'failure', status: 400, data: JSON.stringify([{ ok: 1, message: 2, restore: 3, id: 4 }, false, message, true, id]) }), 'application/json');
const FULL = 'Many people are trying the demo right now, so this one can only be looked at. Try again in a few minutes.';
const NO_FILES = 'The demo doesn’t take files. On your own site this works.';

/** Nothing when it is too big. It is still read to its end, so the browser gets to see the answer, unless it is far too big. */
async function bodyOf(req: IncomingMessage): Promise<Buffer | null> {
	const parts: Buffer[] = [];
	let size = 0;
	for await (const part of req as AsyncIterable<Buffer>) {
		if ((size += part.length) > 8 * BIGGEST) break;
		if (size <= BIGGEST) parts.push(part);
	}
	return size > BIGGEST ? null : Buffer.concat(parts);
}

const busy = new Map<string, number>();
async function serve(req: IncomingMessage, res: ServerResponse) {
	const said = (name: string) => String(req.headers[name] ?? '').split(',').at(-1)!.trim();
	const address = (said('cf-connecting-ip') || said('x-real-ip') || said('x-forwarded-for') || req.socket.remoteAddress || '').slice(0, 45);
	const method = req.method!;
	const reading = method === 'GET' || method === 'HEAD';
	// Taken apart first, so no other way of writing an address gets past the checks below.
	const to = req.url!.startsWith('/') ? URL.parse(ORIGIN + req.url) : null;
	if (to?.origin !== ORIGIN) return text(res, 400, 'That address isn’t right.');
	const path = to.pathname + to.search;
	let page: string;
	try {
		page = decodeURIComponent(to.pathname);
	} catch {
		return text(res, 400, 'That address isn’t right.');
	}
	if (page === '/robots.txt') return text(res, 200, ROBOTS);
	if (page === '/sitemap.xml') return text(res, 200, SITEMAP, 'application/xml; charset=utf-8');
	// Search engines and other sites look for an icon here, whatever the page says.
	const picture = pictures.get(page === '/favicon.ico' ? '/front/favicon.ico' : page);
	if (picture) return void res.writeHead(200, { 'content-type': KINDS[page.split('.').at(-1)!], 'content-length': picture.length, 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' }).end(picture);
	if (path === '/health') return text(res, 200, 'ok');
	if (path === '/service-worker.js' || path.startsWith('/service-worker.js?')) return text(res, 404, 'Not in the demo');

	const id = /(?:^|;\s*)demo=([0-9a-f]{32})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
	const headers: IncomingHttpHeaders = { ...req.headers };
	// Forms are only taken from the site itself, whatever address this runs at.
	const from = URL.parse(String(headers.origin ?? ''));
	const own = from !== null && from.host === headers.host;
	if (own) headers.origin = ORIGIN;
	for (const name of ['x-forwarded-for', 'x-real-ip', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded']) delete headers[name];

	const send = (answer: Answer, extra: Record<string, string> = {}) => {
		const { connection: _, 'keep-alive': __, 'transfer-encoding': ___, ...rest } = answer.headers;
		// Search engines may show the icon next to the front page.
		if (page.startsWith('/app-icon/')) delete rest['x-robots-tag'];
		res.writeHead(answer.status, { ...rest, 'content-length': answer.body.length, ...extra }).end(answer.body);
	};

	/** From the shared copy, for someone who isn't signed in. What it sets is thrown away. */
	const outside = () => lobby.ask(method, path, headers, undefined, new Map());
	/** The same with someone signed in. Never for signing in or out, because that would change it for everyone. */
	const shared = () => (page.startsWith('/auth/') ? outside() : lobby.ask(method, path, headers, undefined, new Map(lobby.jar)));

	// Files of the app and pictures are the same for everyone.
	if (reading && page.startsWith('/_app/')) return send(await shared());
	if (reading && /^\/(img|wall)\//.test(page)) {
		const answer = await shared();
		const mine = id && visitors.get(id);
		return send(answer.status < 400 || !mine ? answer : await mine.ask(method, path, headers));
	}
	const known = id !== undefined && visitors.has(id);
	const looks = /(?:^|;\s*)looks=1(?:;|$)/.test(req.headers.cookie ?? '');
	/** One of the buttons on the sign-in page was pressed. */
	const coming = page === '/auth/login' && to.searchParams.has('with');
	// Without a copy nobody is signed in, so the shared one can answer. Whatever only passes by, such as a search engine, doesn't start one.
	if (reading && !known && !coming && !looks && page === '/') {
		// The sign-in page itself, without going there first. Search engines only take a front page that answers right away.
		const front = await lobby.ask(method, '/auth/choose?next=%2F', headers, undefined, new Map());
		if (front.status === 200) delete front.headers['x-robots-tag'];
		return send(front, id ? {} : { 'set-cookie': cookie(req, randomBytes(16).toString('hex')) });
	}
	if (reading && !known && !coming && !looks) return send(await outside(), id ? {} : { 'set-cookie': cookie(req, randomBytes(16).toString('hex')) });

	const body = reading ? undefined : await bodyOf(req);
	if (body === null) return text(res, 413, 'That is too big for the demo.');
	const visitor = id ?? randomBytes(16).toString('hex');
	const extra: Record<string, string> = id ? {} : { 'set-cookie': cookie(req, visitor) };
	const action = headers['x-sveltekit-action'] === 'true';
	if (path.startsWith('/demo/')) {
		if (method !== 'POST' || !own) return text(res, 404, 'Not found');
		if (path === '/demo/again') {
			void visitors.get(visitor)?.end();
			visitors.delete(visitor);
			return res.writeHead(303, { location: '/', 'cache-control': 'no-store', ...extra }).end();
		}
		const mine = copyFor(visitor, address);
		if (path === '/demo/admin' || path === '/demo/person') await mine?.become(path === '/demo/admin' ? ADMIN.name : OTHER.name);
		return res.writeHead(303, { location: '/', 'cache-control': 'no-store', ...extra }).end();
	}
	const mine = copyFor(visitor, address);
	if (!mine) {
		// Pressing a button still leads in, to a house that can only be looked at.
		if (coming) return res.writeHead(303, { location: '/', 'cache-control': 'no-store', 'set-cookie': [...Object.values(extra), 'looks=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=600'] }).end();
		if (reading) return send(await shared());
		return action ? refuse(res, FULL) : text(res, 503, FULL);
	}
	mine.seen = Date.now();
	if (body?.length && /^multipart\/form-data/i.test(headers['content-type'] ?? '') && /filename="[^"]/.test(body.toString('latin1'))) return action ? refuse(res, NO_FILES, body.toString('latin1').match(/name="id"\r\n\r\n([^\r]*)/)?.[1]) : text(res, 400, NO_FILES);
	send(await mine.ask(method, path, headers, body), extra);
}
const cookie = (req: IncomingMessage, id: string) => `demo=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;

await refresh();
export const server = createServer((req, res) => {
	const who = String(req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for'] ?? req.socket.remoteAddress);
	const now = (busy.get(who) ?? 0) + 1;
	if (now > 60) return void text(res, 429, 'That is a lot at once. Try again in a moment.');
	busy.set(who, now);
	// Whoever stops reading doesn't get to keep an answer in memory.
	res.setTimeout(60_000, () => res.destroy());
	res.on('close', () => (busy.get(who)! > 1 ? busy.set(who, busy.get(who)! - 1) : busy.delete(who)));
	serve(req, res).catch((error) => {
		if (res.headersSent || res.destroyed) return void res.destroy();
		console.error('The demo could not answer:', error instanceof Error ? error.message : error);
		text(res, 503, 'The demo is starting again. Reload the page in a moment.');
	});
});
server.listen(Number(process.env.PORT || 80), process.env.HOST || '0.0.0.0', () => console.log('The demo is ready.'));
for (const signal of ['SIGTERM', 'SIGINT'] as const)
	process.on(signal, () => {
		rmSync(root, { recursive: true, force: true });
		process.exit(0);
	});
