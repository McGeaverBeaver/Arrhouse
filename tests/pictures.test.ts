/** Pictures that one person asks for never spoil them for the others, or hold up a page. */
import { createServer, type Server } from 'node:http';
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';
let s: Awaited<ReturnType<typeof startStandIns>>; let app: App; let friend: Visitor; let other: Server; let url = '';
const son = { looked: [] as string[], wait: 20, hang: false };
const pics: Record<string, Buffer> = {};
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const bare = (id: number) => ({ ...worldTitle(id, 'tv', 'en'), title: 'Plain '+id, name: 'Plain '+id, posterPath: null });
beforeAll(async () => {
	s = await startStandIns(); seerrState.requests = [];
	const ids = Array.from({ length: 30 }, (_, i) => 7301 + i);
	for (const i of ids) { seerrState.tvdb[i] = i + 2000; world.library[`/tv/${i}`] = 'en'; }
	world.called = { name: 'plain', results: ids.slice(0, 15).map(bare) };
	other = createServer(async (req, res) => {
		const at = new URL(req.url!, 'http://x');
		const say = (v: unknown, st = 200) => void res.writeHead(st, { 'content-type': 'application/json' }).end(JSON.stringify(v));
		const f = at.pathname.split('/').at(-1)!;
		if (at.pathname.startsWith('/t/p/')) return void res.writeHead(200, { 'content-type': 'image/png' }).end(pics[f] ?? DOT);
		if (at.pathname.startsWith('/banners/')) return void res.writeHead(200, { 'content-type': 'image/png' }).end(DOT);
		if (at.pathname.endsWith('/system/status')) return say({ appName: 'Sonarr', version: '4.0', startTime: '2025-01-01T00:00:00Z' });
		if (at.pathname.endsWith('/queue')) return say({ totalRecords: 0, records: [] });
		if (!at.pathname.endsWith('/series/lookup')) return say([]);
		son.looked.push(at.searchParams.get('term')!);
		if (son.hang) return;
		await new Promise((r) => setTimeout(r, son.wait));
		const tvdbId = Number(at.searchParams.get('term')!.slice(5));
		say([{ title: 'x', tvdbId, remotePoster: `https://artworks.thetvdb.com/banners/posters/${tvdbId}.png` }]);
	});
	await new Promise<void>((go) => other.listen(0, '127.0.0.1', go));
	url = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: url, TVDB_IMAGE_URL: url }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr'] as const) await v.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	control.person = PEOPLE.friend; friend = new Visitor(app.url); await friend.go('/auth/login?with=authentik');
	await v.post('/manage?/save', { id: 'sonarr', url, key: 'key' });
}, 60_000);
afterAll(async () => { Object.assign(world, { called: null, library: {} }); seerrState.tvdb = {}; await app?.stop(); s?.close(); other?.closeAllConnections(); other?.close(); });
const st = async (p: string) => (await friend.go(p)).status;

it('keeps a poster that somebody asked for as the logo of a channel', async () => {
	pics['full.png'] = pics['fine.png'] = await sharp({ create: { width: 300, height: 450, channels: 3, background: '#336' } }).png().toBuffer();
	expect(await st('/img/new/poster/fine.png')).toBe(200);
	await st('/img/new/station/full.png');
	expect(await st('/img/new/poster/full.png')).toBe(200);
});
it('goes on with other covers after three numbers that Seerr doesn’t know', async () => {
	for (const n of [999001, 999002, 999003]) expect(await st(`/img/cover/${n}`)).toBe(404);
	expect(await st('/img/cover/7330')).toBe(200);
});
it('lets somebody go on to another page while covers are looked up', { timeout: 120_000 }, async () => {
	await app.stop();
	await app.start();
	son.wait = 1000;
	const browser = await chromium.launch({ executablePath: ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync), args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(app.url);
		await page.goto(`${app.url}/search?q=plain`, { waitUntil: 'domcontentloaded' });
		await page.locator('img[src^="/img/cover"]').first().waitFor({ state: 'attached' });
		await new Promise((r) => setTimeout(r, 900));
		const begun = Date.now();
		await page.locator('a[href="/"]').first().click();
		await page.waitForURL((u) => u.pathname === '/', { timeout: 60_000 });
		expect(Date.now() - begun).toBeLessThan(2000);
		// They went on meanwhile, and show up by themselves in a page that stays open.
		son.wait = 300;
		await page.goto(`${app.url}/search?q=plain%20`);
		await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('img[src^="/img/cover"]')].filter((i) => i.naturalWidth).length), { timeout: 40_000 }).toBeGreaterThanOrEqual(13);
	} finally { await browser.close(); }
});
