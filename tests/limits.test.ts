import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { iconsIn } from '../src/lib/server/icons.ts';
import { imageType } from '../src/lib/server/logo.ts';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, PLEX_OWNER, plexSignIn, startStandIns } from './stand-ins.ts';

/** What strangers, and other sites, can't do to this one. */
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let admin: Visitor;
const closing: (() => void)[] = [];
const serve = async (listener: RequestListener) => {
	const server = createServer(listener);
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	closing.push(() => server.close());
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};

beforeAll(async () => {
	services = await startStandIns();
	const pictures = await serve((q, r) => void r.writeHead(200, { 'content-type': 'image/jpeg' }).end(Buffer.alloc(q.url!.includes('huge') ? 16_000_000 : 200_000, 1)));
	app = await new App({ PLEX_TV_URL: services.tv, PLEX_APP_URL: services.tv, TMDB_IMAGE_URL: pictures, PICTURE_CACHE_MB: '2' }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await local.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	await app.stop();
	await app.start({ OWNER: PEOPLE.admin.email });
	admin = await as(PEOPLE.admin);
	plexSignIn.person = PLEX_OWNER;
	expect((await admin.post('/manage/sign-in?/ways', { way: 'server', on: '1' })).html).toContain('People can sign in with Plex now.');
}, 60_000);
afterAll(async () => {
	await app.stop();
	services.close();
	for (const close of closing) close();
});

it('doesn’t let a stranger flood plex.tv, or keep others from signing in', async () => {
	const start = (address: string) => fetch(app.url + '/auth/login?with=plex', { redirect: 'manual', headers: { 'cf-connecting-ip': address } });
	let before = plexSignIn.pins;
	const answers = await Promise.all(Array.from({ length: 150 }, () => start('203.0.113.9')));
	expect(plexSignIn.pins - before).toBe(20);
	expect(answers.filter((a) => a.headers.get('location') === '/auth/problem')).toHaveLength(130);

	const other = new Visitor(app.url);
	await other.go('/auth/login?with=plex');
	// The same note again and again asks Plex nothing after a while.
	const note = [...other.cookies];
	expect((await other.go('/auth/with-plex')).url).toBe('/');
	const again = new Visitor(app.url);
	let last = '';
	for (let i = 0; i < 21; i++) {
		again.cookies = new Map(note);
		last = (await again.go('/auth/with-plex')).html;
	}
	expect(last).toContain('Too many sign-ins at once');

	before = plexSignIn.pins;
	await Promise.all(Array.from({ length: 200 }, (_, i) => start(`198.51.100.${i}`)));
	expect(plexSignIn.pins - before).toBeLessThan(100);
});

it('takes the right local code whatever strangers tried before', async () => {
	const fresh = await new App({}).start();
	const stranger = new Visitor(fresh.url);
	for (let i = 0; i < 15; i++) expect((await stranger.post('/auth/local', { code: 'nope' })).status).toBe(400);
	expect((await new Visitor(fresh.url).post('/auth/local', { code: fresh.code() })).url).toBe('/setup');
	await fresh.stop();
});

it('reads the address of an icon once, not twice', () => {
	const { icons } = iconsIn('<link rel="icon" href="&#x2F;a.png?b=1&amp;c=&amp;quot;">', new URL('https://photos.example.com/'));
	expect(icons.map((i) => i.url.href)).toEqual(['https://photos.example.com/a.png?b=1&c=&quot;']);
});

it('goes on while it reads a page or picture made to be slow', async () => {
	const pages = ['<link '.repeat(400_000), '<base '.repeat(400_000), '<title '.repeat(400_000), '<link rel="icon" href="/x.png?">'.repeat(80_000)];
	const url = await serve((q, r) => void r.writeHead(200, { 'content-type': 'text/html' }).end(pages[Number(q.url!.slice(1))] ?? ''));
	for (const i of pages.keys()) {
		const saved = admin.post('/manage/apps?/save', { id: '0', name: `Slow ${i}`, url: `${url}/${i}`, minRole: 'viewer' });
		let worst = 0;
		for (let n = 0; n < 12; n++) {
			const from = performance.now();
			await fetch(app.url + '/health');
			worst = Math.max(worst, performance.now() - from);
			await new Promise((done) => setTimeout(done, 40));
		}
		await saved;
		expect(worst).toBeLessThan(500);
	}
	const from = performance.now();
	expect(imageType(Buffer.from('<!---->'.repeat(140) + 'x'))).toBe(null);
	expect(imageType(Buffer.from('<?xml version="1.0"?><!-- a --> <!-- b - c --><svg>'))).toBe('image/svg+xml');
	expect(performance.now() - from).toBeLessThan(200);
}, 30_000);

it('keeps the pictures within their room', async () => {
	const friend = await as(PEOPLE.friend);
	const folder = join(app.config, 'cache');
	for (let i = 0; i < 30; i++) expect((await friend.go(`/img/new/backdrop/z${i}.jpg`)).status).toBe(200);
	expect(readdirSync(folder).reduce((sum, f) => sum + statSync(join(folder, f)).size, 0)).toBeLessThanOrEqual(2_000_000);
	expect((await friend.go('/img/new/backdrop/z29.jpg')).status).toBe(200);
	expect((await friend.go('/img/new/backdrop/huge.jpg')).status).toBe(502);
});

it('keeps its database to itself, and doesn’t start without its address', () => {
	for (const f of readdirSync(app.config).filter((f) => f.startsWith('home.db'))) expect(statSync(join(app.config, f)).mode & 0o777).toBe(0o600);
	const { status, stderr } = spawnSync('node', ['build'], { env: { PATH: process.env.PATH, NODE_ENV: 'production', PORT: '0', CONFIG_DIR: new App({}).config }, timeout: 10_000, encoding: 'utf8' });
	expect(status).toBe(1);
	expect(stderr).toContain('ORIGIN is not set');
	for (const [ORIGIN, said] of [[undefined, 'ORIGIN is not set'], [' ', 'ORIGIN is not set'], ['home.example.com', '“home.example.com”, which isn’t a full address'], ['home.example.com:8080', 'isn’t a full address']]) {
		const start = spawnSync('node', ['start.js'], { env: { PATH: process.env.PATH, NODE_ENV: 'production', PORT: '0', CONFIG_DIR: new App({}).config, ...(ORIGIN !== undefined && { ORIGIN }) }, timeout: 10_000, encoding: 'utf8' });
		expect(start.status, ORIGIN).toBe(1);
		expect(start.stderr.trim().split('\n'), ORIGIN).toEqual([expect.stringContaining(said!)]);
	}
});
