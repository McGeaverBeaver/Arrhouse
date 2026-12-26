import { afterAll, beforeAll, expect, test } from 'vitest';
import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import { judge, KINDS, play, RATINGS, stats, STEADY, type Measured } from '../src/lib/streaming.ts';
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

test('the address around the proxy has to be this site', async () => {
	const direct = (address: string) => me.post('/manage/test?/direct', { address });
	expect((await direct(`http://127.0.0.1:${at()}`)).html).toContain('not this site');
	expect((await direct(app.url)).html).toContain('wherever it can be reached');
	expect((await me.go('/settings/test')).headers.get('content-security-policy')).toContain(app.url);
	expect((await direct('')).html).toContain('through this site’s normal address');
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
		expect((await admin.go('/manage/test')).html).toContain('Connect Plex to also');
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
		expect(setup).toContain('stay up to date');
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
		const { ticket } = JSON.parse((await json(admin, '/test/start')).html) as { ticket: string };
		await json(admin, '/test/done', { ticket, relay: true, missing: [], outcome: { level: 3, speed: 64, slowest: 48, idle: 18, busy: 41 } });
		expect((await admin.go('/manage/test')).html).toContain('Plex only through its relay');

		await admin.post('/manage/test?/own', {});
		expect(await policy()).toBe("'self'");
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
		expect((await admin.go('/manage/test')).html).toContain('the last addresses it gave');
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
