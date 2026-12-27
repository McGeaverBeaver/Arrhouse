import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { judge, KINDS, play, RATINGS, stats, STEADY, type Measured } from '../src/lib/streaming.ts';
import { pick, readPlex, stepsOf } from '../src/lib/fromplex.ts';
import { browserOf, goodFacts, inShort } from '../src/lib/plays.ts';
import { isBare } from '../src/lib/server/tester.ts';
import { App, Visitor } from './app.ts';
import { control, KEYS, plexAccount, startStandIns } from './stand-ins.ts';

const flat = (mbps: number, n: number) => Array<number>(n).fill(mbps);
/** What the browser would see on a line of so many Mbps: the steady part is never sent faster than its pace. */
const on = (mbps: number, over: Partial<Measured> = {}): Measured => ({ burst: flat(mbps, 20), steady: flat(Math.min(mbps, STEADY.mbps), 36), wait: 50, idle: [20], busy: [40], ...over });
const name = (m: Measured) => RATINGS[judge(m).level].name;

test('a steady connection gets the rating that fits what it can play', () => {
	expect([1, 7.5, 9, 22, 64, 212, 900].map((n) => name(on(n)))).toEqual(['Potato', 'Shaky', 'Shaky', 'Okay', 'Good', 'Superb', 'Superb']);
	expect(judge(on(64)).plays).toEqual(['Smooth', 'Smooth', 'Some pauses']);
	expect(judge(on(1)).plays[2]).toBe('Won’t play');
});

test('dips count when a player would notice them', () => {
	// A short one is in the buffer.
	const short = flat(60, 36);
	short.fill(0, 10, 16);
	expect(name(on(60, { steady: short }))).toBe('Good');
	// The same average, but gone for most of the time.
	const long = flat(0, 36);
	long.fill(90, 0, 6);
	expect(judge(on(60, { burst: flat(60, 4), steady: long })).level).toBeLessThan(3);
	expect(judge(on(60, { steady: flat(0, 36) })).slowest).toBe(0);
});

test('a line that is faster than what is sent isn’t held against it', () => {
	const o = judge(on(500));
	expect(o).toMatchObject({ level: 4, speed: 500, pauses: 0 });
	expect(o.slowest).toBeGreaterThan(400);
	// Even when every step comes in a little unevenly.
	expect(name(on(500, { steady: Array.from({ length: 36 }, (_, i) => (i % 2 ? 100 : 80)) }))).toBe('Superb');
});

test('nothing at all is a potato, and the numbers can still be shown', () => {
	const o = judge({ burst: [0], steady: flat(0, 36), wait: 3000, idle: [900], busy: [] });
	expect(o.level).toBe(0);
	expect(stats(o).map((s) => s.value).join()).not.toMatch(/NaN|Infinity|undefined/);
	expect(judge({ burst: [], steady: [], wait: 0, idle: [], busy: [] }).level).toBe(0);
	expect(play(flat(1000, 4), 0, KINDS[0].mbps).start).toBeLessThan(1);
});

/** Plex from far away: every answer takes a round trip, and a connection sends twice as much in each one, as long as it is used. */
async function farAway(trip: number, mbps: number) {
	const sizes: Record<string, number> = { '/web/a.js': 87_000, '/web/b.js': 470_000, '/web/c.js': 2_000_000, '/web/d.js': 3_500_000 };
	const windows = new WeakMap<object, number>();
	const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
	let free = 0;
	const server = createServer(async (req, res) => {
		await pause(trip);
		const size = sizes[req.url!.split('?')[0]];
		res.writeHead(200, { 'content-length': size });
		for (let sent = 0; sent < size && !res.destroyed; ) {
			const window = windows.get(req.socket) ?? 14_600;
			const now = Math.min(window, size - sent);
			const began = Date.now();
			// All connections share the line, in pieces so they take turns.
			for (let i = 0; i < now; i += 32_768) {
				const bytes = Math.min(32_768, now - i);
				free = Math.max(free, Date.now()) + (bytes * 8) / (mbps * 1000);
				if (free - Date.now() > 3) await pause(free - Date.now());
				res.write(Buffer.alloc(bytes));
			}
			sent += now;
			if (now === window) windows.set(req.socket, Math.min(window * 2, 8_000_000));
			if (sent < size) await pause(Math.max(0, trip - (Date.now() - began)));
		}
		res.end();
	}).listen(0, '127.0.0.1');
	await new Promise((done) => server.once('listening', done));
	const files = Object.entries(sizes).map(([path, size]) => ({ path, size }));
	// A browser reads on by itself. Here somebody has to.
	const real = globalThis.fetch;
	vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
		const response = await real(url, { ...init, mode: 'cors' });
		void response.arrayBuffer().catch(() => {});
		return response;
	});
	const { steps } = await readPlex(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, files, 'burst', new AbortController().signal, () => {}).finally(() => vi.unstubAllGlobals());
	server.closeAllConnections();
	server.close();
	return judge(on(0, { burst: steps, steady: steps })).speed;
}

test.for([[60, 100], [160, 100], [100, 300], [160, 8]] as const)('a server %i ms away on a line of %i Mbps isn’t taken for a slow one', { timeout: 15_000, /* It measures time, so a busy machine can spoil one. */ retry: 2 }, async ([trip, mbps]) => {
	const speed = await farAway(trip, mbps);
	expect(speed).toBeGreaterThan(mbps * 0.6);
	expect(speed).toBeLessThan(mbps * 1.2);
});

// ---- The server's side.

let app: App;
let me: Visitor;
let service: Server;
const at = () => (service.address() as AddressInfo).port;
beforeAll(async () => {
	service = createServer((_, res) => void res.writeHead(401).end()).listen(0, '127.0.0.1');
	app = await new App({ LOCAL_LOGIN: 'true' }).start();
	me = new Visitor(app.url);
	await me.go('/auth/local');
	await me.post('/auth/local', { code: app.code() });
});
afterAll(async () => {
	service.close();
	await app.stop();
});
const json = (v: Visitor, path: string, body: object = {}) => v.go(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const start = async () => (JSON.parse((await json(me, '/test/start')).html) as { ticket: string }).ticket;
const get = (path: string, init: RequestInit = {}) => fetch(app.url + path, init);

test('an admin adds services, and people only see their names', async () => {
	const add = (host: string, port = '', name = 'Plex') => me.post('/manage/test?/save', { name, host, port });
	expect((await add('not an address')).html).toContain('That isn’t an address');
	expect((await add('a.example.com;script-src')).html).toContain('That isn’t an address');
	expect((await add("a.example.com' *")).html).toContain('That isn’t an address');
	expect((await add('127.0.0.1', '99999')).html).toContain('A port is a number');
	expect((await add('127.0.0.1', String(at()))).html).toContain('Plex answers.');
	expect((await add('127.0.0.1', '1', 'Gone')).html).toContain('from the server it doesn’t answer');
	expect((await add('127.0.0.1', '2', 'plex')).html).toContain('There already is one called');
	const page = await me.go('/settings/test');
	expect(page.headers.get('content-security-policy')).toContain(`connect-src 'self' http://127.0.0.1:${at()} http://127.0.0.1:1;`);
	expect(page.html.replace(/<script[\s\S]*?<\/script>/g, '')).not.toContain(String(at()));
	expect((await me.go('/')).headers.get('content-security-policy')).toContain("connect-src 'self';");
});

test('data is only for whoever has a turn, once, and can’t be made smaller', async () => {
	expect((await get('/test/start', { method: 'POST', headers: { origin: app.url } })).status).toBe(401);
	expect((await get('/test/data?part=burst&ticket=made-up')).status).toBe(403);
	expect((await get('/test/ping?ticket=made-up')).status).toBe(403);
	const ticket = await start();
	expect((await get(`/test/ping?ticket=${ticket}`)).status).toBe(204);
	const data = await get(`/test/data?part=burst&ticket=${ticket}`, { headers: { 'accept-encoding': 'gzip, br' } });
	expect(data.headers.get('content-encoding')).toBeNull();
	expect(data.headers.get('cache-control')).toContain('no-store');
	expect((await data.arrayBuffer()).byteLength).toBe(100_000_000);
	expect((await get(`/test/data?part=burst&ticket=${ticket}`)).status).toBe(403);
	expect((await get(`/test/data?part=other&ticket=${ticket}`)).status).toBe(403);
});

test('the steady part keeps its pace, and ends with the turn', async () => {
	const ticket = await start();
	const from = (await get(`/test/data?part=steady&ticket=${ticket}`)).body!.getReader();
	const began = Date.now();
	let bytes = 0;
	while (Date.now() - began < 1500) bytes += (await from.read()).value!.length;
	const mbps = (bytes * 8) / (Date.now() - began) / 1000;
	expect(mbps).toBeGreaterThan(70);
	expect(mbps).toBeLessThan(110);
	expect((await json(me, '/test/done', { ticket, outcome: null })).status).toBe(200);
	for (let i = 0; i < 50 && !(await from.read()).done; i++);
	expect((await from.read()).done).toBe(true);
});

test('someone who stops reading is let go when the turn is over', async () => {
	const ticket = await start();
	const { port, hostname } = new URL(app.url);
	const socket = connect(Number(port), hostname);
	socket.write(`GET /test/data?part=burst&ticket=${ticket} HTTP/1.1\r\nhost: ${hostname}:${port}\r\n\r\n`);
	await new Promise((done) => socket.once('readable', done));
	const began = Date.now();
	const open = async () => (await promisify(execFile)('ss', ['-tnH', 'state', 'established', `( sport = :${port} and dport = :${socket.localPort} )`])).stdout.trim() !== '';
	expect(await open()).toBe(true);
	while (Date.now() - began < 45_000 && (await open())) await new Promise((done) => setTimeout(done, 500));
	expect(Date.now() - began).toBeGreaterThan(35_000);
	expect(Date.now() - began).toBeLessThan(43_000);
	socket.destroy();
}, 50_000);

test('only a plain address gets into the security policy', () => {
	for (const good of ['https://plex.example.com', 'http://192.168.1.5:32400', 'https://[fd00::1]:8443']) expect(isBare(good), good).toBe(true);
	for (const bad of ['https://a;script-src', 'https://*', "https://a'b", 'https://a,b', 'https://a.example.com/', 'https://a.example.com/x', 'https://u:p@a.example.com', 'ftp://a.example.com', 'a.example.com', `https://${'long.'.repeat(60)}com`, '']) expect(isBare(bad), bad).toBe(false);
});

test('a result is taken once, at the end of a real test, and shown to admins', async () => {
	const outcome = { level: 3, speed: 64, slowest: 48, idle: 18, busy: 41 };
	const ticket = await start();
	expect((await json(me, '/test/done', { ticket, outcome, missing: ['Gone', '<b>made up</b>'] })).status).toBe(200);
	expect((await json(me, '/test/done', { ticket, outcome })).status).toBe(403);
	for (const bad of [{ ...outcome, level: 9 }, { ...outcome, speed: 'fast' }, { ...outcome, idle: -1 }]) await json(me, '/test/done', { ticket: await start(), outcome: bad });
	const page = (await me.go('/manage/test')).html;
	expect(page.match(/64 Mbps, 18 ms/g)).toHaveLength(1);
	expect(page).toContain('No answer from Gone');
	expect(page).not.toContain('made up');
});

test('what a browser says about a device is for admins, and has to make sense', async () => {
	const outcome = { level: 3, speed: 65, slowest: 48, idle: 18, busy: 41 };
	const facts = [{ name: 'HEVC (H.265)', value: '4K' }, { name: 'Made up', value: 'nonsense' }, { name: 'Screen', value: 'x'.repeat(500) }, { name: 'AV1', value: 4 }, null];
	await json(me, '/test/done', { ticket: await start(), outcome, plex: true, facts });
	const page = (await me.go('/manage/test')).html.replace(/<script[\s\S]*?<\/script>/g, '');
	expect(page).toContain('From Plex');
	expect(page).toContain('HEVC (H.265)');
	expect(page).not.toMatch(/nonsense|x{61}|AV1/);
	expect(goodFacts('no')).toEqual([]);
});

test('browsers are told apart', () => {
	expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0')).toBe('Edge 159 on Windows');
	expect(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1')).toBe('Safari 26.1 on iPhone');
	expect(browserOf('Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36')).toBe('Chrome 159 on Android');
	expect(browserOf('')).toBe('Another browser');
	expect(inShort([{ name: 'H.264', value: '4K' }, { name: 'HEVC 10-bit', value: '4K' }, { name: 'HDR10', value: 'Yes' }, { name: 'HDR screen', value: 'Yes' }])).toContain('4K with HDR');
	expect(inShort([{ name: 'H.264', value: '4K' }, { name: 'HEVC 10-bit', value: 'Not in this browser' }])).toContain('plays HD movies');
	expect(inShort([])).toBe('');
});

test('files from Plex are turned into what came in every step', () => {
	// 250 kB in a second is 2 Mbps.
	expect(stepsOf([{ from: 100, to: 1100, bytes: 250_000 }], 1100)).toEqual([2, 2, 2, 2]);
	// Two at once count together, and one that never came counts for nothing.
	const steps = stepsOf([{ from: 0, to: 500, bytes: 125_000 }, { from: 0, to: 1000, bytes: 250_000 }, { from: 600, to: Infinity, bytes: 9_000_000 }], 1000);
	expect(steps).toEqual([4, 4, 2, 2]);
	expect(stepsOf([{ from: 0, to: 100, bytes: 1_250_000 }], 90)).toEqual([100]);
	const files = [100_000, 500_000, 3_000_000].map((size) => ({ path: '/web/a.js', size }));
	expect(pick(files, 0).size).toBe(100_000);
	expect(pick(files, 100_000, 100_000).size).toBe(500_000);
	expect(pick(files, 100_000, 500_000).size).toBe(3_000_000);
	expect(pick(files, 1300, 3_000_000).size).toBe(500_000);
});

test('nobody can go on testing forever, and it can be turned off', async () => {
	let last = '';
	for (let i = 0; i < 13; i++) last = (await json(me, '/test/start')).html;
	expect(last).toBe('{"full":true}');
	await me.post('/manage/test?/turn', {});
	expect((await me.go('/settings/test')).url).toBe('/settings');
	expect((await json(me, '/test/start')).status).toBe(404);
	expect((await me.go('/settings')).html).not.toContain('href="/settings/test"');
});

test('Plex is in the test by itself, at the addresses it has now', async () => {
	const services = await startStandIns();
	const site = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	try {
		let admin = new Visitor(site.url);
		await admin.post('/auth/local', { code: site.code() });
		expect((await admin.go('/manage/test')).html).toContain('Connect Plex to check it too');
		const house = { name: 'House', id: 'machine1', owned: true, urls: [services.plex] };
		plexAccount.servers = [{ ...house, id: 'another', more: [{ uri: 'https://other.example.com', local: false, relay: false }] }];
		await admin.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
		const policy = async () => (await admin.go('/settings/test')).headers.get('content-security-policy')!.match(/connect-src ([^;]*)/)![1];
		// Another server of the same account isn't this one. On a site without HTTPS, the saved address still helps at home.
		await expect.poll(policy, { timeout: 5000 }).toBe(`'self' ${services.plex}`);

		plexAccount.servers = [{ ...house, more: [
			{ uri: 'https://192-168-1-10.abc.plex.direct:32400', local: true, relay: false }, { uri: 'https://203-0-113-7.abc.plex.direct:32400', local: false, relay: false },
			{ uri: 'https://198-51-100-1.abc.plex.direct:8443', local: false, relay: true }, { uri: 'https://a;script-src *', local: false, relay: false }
		] }];
		const restart = async () => {
			await site.stop();
			await site.start({ LOCAL_LOGIN: 'true' });
			admin = new Visitor(site.url);
			await admin.post('/auth/local', { code: site.code() });
		};
		await restart();
		const ALL = `'self' https://203-0-113-7.abc.plex.direct:32400 ${services.plex} https://192-168-1-10.abc.plex.direct:32400 https://198-51-100-1.abc.plex.direct:8443`;
		expect((await policy()).split(' ').sort()).toEqual(ALL.split(' ').sort());
		const asked = plexAccount.asked;
		const page = (await admin.go('/settings/test')).html;
		expect(plexAccount.asked).toBe(asked);
		expect(page).not.toContain(KEYS.plex);
		expect(page.replace(/<script[\s\S]*?<\/script>/g, '')).not.toContain('plex.direct');
		const setup = (await admin.go('/manage/test')).html;
		expect(setup).toContain('Ready');
		expect(setup).not.toContain('plex.direct');

		// An answer that makes no sense doesn't get to fill the page's header.
		const many = Array.from({ length: 20_000 }, (_, i) => ({ uri: `https://a${i}.abc.plex.direct:32400`, local: true, relay: false }));
		plexAccount.servers = [{ ...house, more: [{ uri: `https://${'long.'.repeat(300)}com`, local: false, relay: false }, ...many, { uri: 'https://203-0-113-7.abc.plex.direct:32400', local: false, relay: false }] }];
		await restart();
		const few = await policy();
		expect(few).toContain('203-0-113-7');
		expect(few).not.toContain('long.');
		expect(few.split(' ').length).toBeLessThan(25);

		// The address of the house changed.
		plexAccount.servers = [{ ...house, more: [{ uri: 'https://203-0-113-8.abc.plex.direct:32400', local: false, relay: false }] }];
		await restart();
		expect(await policy()).toContain('203-0-113-8');
		expect(await policy()).not.toContain('203-0-113-7');

		// What only the relay reached is said, and is a yes.
		const { ticket, files } = JSON.parse((await json(admin, '/test/start')).html) as { ticket: string; files: object[] };
		// Asked without a key, and from small to large.
		expect(files).toEqual([{ path: '/web/static/icon-1a@2x.png', size: 14_000, picture: true }, { path: '/web/static/mid-1a.png', size: 80_000, picture: true }, { path: '/web/js/vendor-1a.js', size: 400_000 }, { path: '/web/static/big-1a.png', size: 450_000, picture: true }, { path: '/web/js/main-1a.js', size: 3_000_000 }]);
		await json(admin, '/test/done', { ticket, relay: true, missing: [], outcome: { level: 3, speed: 64, slowest: 48, idle: 18, busy: 41 } });
		expect((await admin.go('/manage/test')).html).toContain('Plex only through its relay');

		await admin.post('/manage/test?/own', {});
		expect(await policy()).toBe("'self'");
		expect((await json(admin, '/test/start')).html).toContain('"files":[]');
		await admin.post('/manage/test?/own', { on: 'on' });
		expect(await policy()).toContain('203-0-113-8');
		// One that was typed is tried as well, and isn't a second Plex.
		await admin.post('/manage/test?/save', { name: 'plex', host: '127.0.0.1', port: '1' });
		expect(await policy()).toMatch(/^'self' http:\/\/127\.0\.0\.1:1 .*203-0-113-8/);
		expect((await admin.go('/settings/test')).html).not.toMatch(/name:"plex"/);
		await admin.post('/manage/test?/remove', { id: '1' });

		control.down.tv = true;
		await restart();
		// The internet at home is down. What came before may still work there.
		expect(await policy()).toContain('203-0-113-8');
		expect((await admin.go('/manage/test')).html).toContain('Using the last known addresses');
		const again = JSON.parse((await json(admin, '/test/start')).html) as { ticket: string };
		expect((await admin.go(`/test/server?ticket=${again.ticket}`)).html).toBe('{"runs":true}');
		expect((await admin.go('/test/server?ticket=made-up')).status).toBe(403);
		expect((await fetch(`${site.url}/test/server?ticket=${again.ticket}`, { redirect: 'manual' })).status).toBe(303);
	} finally {
		control.down.tv = false;
		plexAccount.servers = [];
		await site.stop();
		services.close();
	}
}, 40_000);

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
test('a list of pictures that Plex was too busy for is not kept, and tests at the same time share one look', { timeout: 40_000 }, async () => {
	const services = await startStandIns();
	let busy = true;
	let looks = 0;
	const plex = createServer(async (req, res) => {
		if (busy && req.url!.endsWith('.png')) return void res.writeHead(503).end();
		if (req.method === 'GET' && req.url!.endsWith('main-1a.js')) looks++;
		const answer = await fetch(services.plex + req.url, { method: req.method, headers: req.url!.startsWith('/web/') ? {} : { 'x-plex-token': KEYS.plex, accept: 'application/json' } });
		res.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? '', ...(answer.headers.has('content-length') && { 'content-length': answer.headers.get('content-length')! }) }).end(Buffer.from(await answer.arrayBuffer()));
	}).listen(0, '127.0.0.1');
	await new Promise((done) => plex.once('listening', done));
	const site = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	try {
		const admin = new Visitor(site.url);
		await admin.post('/auth/local', { code: site.code() });
		await admin.post('/manage?/save', { id: 'plex', url: `http://127.0.0.1:${(plex.address() as AddressInfo).port}`, key: KEYS.plex });
		const pictures = async () => (JSON.parse((await json(admin, '/test/start')).html) as { files: { picture?: boolean }[] }).files.filter((f) => f.picture).length;
		expect(await pictures()).toBe(0);
		busy = false;
		looks = 0;
		expect(await Promise.all([pictures(), pictures()])).toEqual([3, 3]);
		expect(await pictures()).toBe(3);
		expect(looks).toBe(1);
	} finally {
		await site.stop();
		services.close();
		plex.closeAllConnections();
		plex.close();
	}
});

test.skipIf(!CHROME)('at home it measures Plex when the outside address leads nowhere, and otherwise says why not', { timeout: 180_000 }, async () => {
	const services = await startStandIns();
	const listen = async (server: Server) => {
		await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
		return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	};
	// A router that doesn't let a device at home use the outside address.
	const outside = createServer(() => {});
	let broken = false;
	let asked: string[] = [];
	/** What Plex got cookies with. */
	const cookies: string[] = [];
	/** The same as the site at first, only with another port. */
	let host = '127.0.0.1';
	const inside = createServer(async (req, res) => {
		await new Promise((done) => setTimeout(done, req.url === '/' ? 1300 : 0));
		if (broken && req.url!.startsWith('/web/')) return void req.socket.destroy();
		// The other address leads nowhere.
		if (!req.headers.host!.startsWith(`${host}:`)) return;
		if (req.headers.cookie) cookies.push(req.url!);
		const answer = await fetch(services.plex + req.url);
		if (answer.ok) asked.push(req.url!);
		res.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'text/javascript' }).end(Buffer.from(await answer.arrayBuffer()));
	});
	const away = await listen(outside);
	await new Promise<void>((done) => inside.listen(0, '0.0.0.0', done));
	const home = (at: string) => `http://${at}:${(inside.address() as AddressInfo).port}`;
	plexAccount.servers = [{ name: 'House', id: 'machine1', owned: true, urls: [services.plex], more: [{ uri: away, local: false, relay: false }, { uri: home('127.0.0.1'), local: true, relay: false }, { uri: home('127.0.0.2'), local: true, relay: false }] }];
	const site = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server', '--disable-features=LocalNetworkAccessChecks'] });
	try {
		const admin = new Visitor(site.url);
		await admin.post('/auth/local', { code: site.code() });
		await admin.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
		const context = await browser.newContext({ serviceWorkers: 'block' });
		await context.addCookies([...admin.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: site.url })));
		const page = await context.newPage();
		// Through Cloudflare the site can't see that someone is at home, and the person allowed the browser to look there before.
		await page.route(`${site.url}/settings/test`, async (r) => r.continue({ headers: { ...(await r.request().allHeaders()), 'cf-connecting-ip': '203.0.113.7' } }));
		await page.addInitScript(() => {
			navigator.permissions.query = async () => ({ state: 'granted' }) as PermissionStatus;
		});
		const run = async (start: string) => {
			await page.getByRole('button', { name: start }).click();
			await page.getByRole('heading', { name: 'Testing…' }).waitFor();
			await page.getByText('Nerd stats').waitFor({ timeout: 40_000 });

		};
		await page.goto(`${site.url}/settings/test`, { waitUntil: 'networkidle' });
		await page.route(`${services.plex}/**`, (r) => r.abort());
		await run('Start the test');
		expect(await page.locator('details').textContent()).toContain('Measured from Plex');
		expect(await page.locator('.from').first().textContent()).toMatch(/Test run from\s*Plex/);
		await page.locator('.health').waitFor();
		expect(await page.locator('.health').textContent()).toMatch(/Plex server\s*Healthy/);
		expect(site.log).not.toContain('went through this site');
		broken = true;
		await run('Test again');
		expect(await page.locator('details').textContent()).toContain('Measured through this site');
		expect(await page.locator('.from').first().textContent()).toMatch(/Test run from\s*This website/);
		await expect.poll(() => site.log).toContain('Plex answered, but no download came in');
		expect(site.log.split('went through this site')[1]).not.toMatch(/127\.0\.0\.1|machine1/);
		broken = false;
		expect(cookies).toEqual([]);

		// A proxy in front that adds a security header of its own. The browser follows both.
		let second = "default-src 'self' 'unsafe-inline'; connect-src 'self' https://plex.tv; img-src *";
		await page.route(`${site.url}/settings/test`, async (r) => {
			const answer = await r.fetch({ headers: { ...(await r.request().allHeaders()), 'cf-connecting-ip': '203.0.113.7' } });
			await r.fulfill({ response: answer, headers: { ...answer.headers(), 'content-security-policy': `${answer.headers()['content-security-policy']}, ${second}` } });
		});
		await page.reload({ waitUntil: 'networkidle' });
		// A picture would get the cookies of this site when only the port is different.
		await run('Start the test');
		expect(await page.locator('.after').textContent()).toContain('Couldn’t check');
		expect(cookies).toEqual([]);

		host = '127.0.0.2';
		asked = [];
		await run('Test again');
		expect(await page.locator('details').textContent()).toContain('Measured from Plex');
		expect(await page.locator('.from').first().textContent()).toMatch(/Test run from\s*Plex/);
		expect(asked.filter((a) => a.includes('/static/big-')).length).toBeGreaterThan(20);
		expect(asked.filter((a) => !a.includes('/static/'))).toEqual([]);
		expect(cookies).toEqual([]);

		// Without pictures nobody can tell, so it isn't called working or broken.
		second = `default-src 'self' 'unsafe-inline'; frame-src ${home(host)}`;
		await page.reload({ waitUntil: 'networkidle' });
		await run('Start the test');
		expect(await page.locator('.after').textContent()).toContain('Couldn’t check');
		expect(await page.locator('.after').textContent()).not.toContain('Working');
		expect(await page.locator('details').textContent()).toContain('Not from Plex: a security header that your proxy adds');
	} finally {
		await browser.close();
		plexAccount.servers = [];
		await site.stop();
		services.close();
		for (const s of [outside, inside]) {
			s.closeAllConnections();
			s.close();
		}
	}
});
