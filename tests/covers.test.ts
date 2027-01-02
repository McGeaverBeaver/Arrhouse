import { createServer, type Server } from 'node:http';
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** Posters of shows that TMDB has none of, and the title where there is no poster at all. */
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
let other: Server;
let url = '';
/** What Sonarr was asked, how many at once, and whether it answers. */
const sonarr = { looked: [] as string[], now: 0, most: 0, down: false, fetched: 0 };
const bare = (id: number, kind: 'movie' | 'tv', title: string) => ({ ...worldTitle(id, kind, 'en'), title, name: title, posterPath: null });

beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	seerrState.tvdb = { 7301: 9001, 7302: 9002, 7303: 9003, 7304: 9004 };
	world.library = { '/tv/7301': 'en', '/tv/7302': 'en', '/tv/7303': 'en', '/tv/7304': 'en' };
	world.called = { name: 'plain', results: [bare(7301, 'tv', 'Plain Sailing'), bare(7302, 'tv', 'Plain Nothing'), bare(7305, 'movie', 'Plain Movie'), worldTitle(7306, 'movie', 'en')] };
	other = createServer(async (req, res) => {
		const at = new URL(req.url!, 'http://x');
		const say = (value: unknown, status = 200) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
		if (at.pathname.startsWith('/banners/')) return sonarr.fetched++, void res.writeHead(200, { 'content-type': 'image/png' }).end(DOT);
		if (at.pathname.endsWith('/system/status')) return say({ appName: 'Sonarr', version: '4.0', startTime: '2025-01-01T00:00:00Z' });
		if (at.pathname.endsWith('/queue')) return say({ totalRecords: 0, records: [] });
		if (!at.pathname.endsWith('/series/lookup')) return say([]);
		sonarr.looked.push(at.searchParams.get('term')!);
		sonarr.most = Math.max(sonarr.most, ++sonarr.now);
		await new Promise((r) => setTimeout(r, 60));
		sonarr.now--;
		if (sonarr.down) return say({}, 503);
		const tvdbId = Number(at.searchParams.get('term')!.slice(5));
		say([{ title: 'x', tvdbId, ...(tvdbId === 9002 ? {} : { remotePoster: `https://artworks.thetvdb.com/banners/posters/${tvdbId}.png` }) }]);
	});
	await new Promise<void>((go) => other.listen(0, '127.0.0.1', go));
	url = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr, TVDB_IMAGE_URL: url }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr'] as const) await v.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	control.person = PEOPLE.friend;
	friend = new Visitor(app.url);
	await friend.go('/auth/login?with=authentik');
	expect((await v.post('/manage?/save', { id: 'sonarr', url, key: 'key' })).html).toContain('Connected');
}, 60_000);
afterAll(async () => {
	Object.assign(world, { called: null, library: {} });
	seerrState.tvdb = {};
	await app?.stop();
	s?.close();
	other?.close();
});
const cover = async (id: number | string) => (await friend.go(`/img/cover/${id}`)).status;

it('only looks for shows without a poster', async () => {
	const { html } = await friend.go('/search?q=plain');
	expect([...new Set(html.match(/\/img\/cover\/\d+/g))].sort()).toEqual(['/img/cover/7301', '/img/cover/7302']);
	// Nothing is looked up before a page shows one.
	expect(sonarr.looked).toEqual([]);
});
it('finds it once, one after the other, and remembers that there is none', async () => {
	expect(await Promise.all([7301, 7301, 7303, 7302].map(cover))).toEqual([200, 200, 200, 404]);
	expect(sonarr).toMatchObject({ most: 1, fetched: 2 });
	expect(sonarr.looked.sort()).toEqual(['tvdb:9001', 'tvdb:9002', 'tvdb:9003']);
	expect([await cover(7301), await cover(7302)]).toEqual([200, 404]);
	expect(sonarr.looked).toHaveLength(3);
	expect((await fetch(`${app.url}/img/cover/7301`, { redirect: 'manual' })).status).toBe(401);
	expect([await cover('0'), await cover('x')]).toEqual([404, 404]);
});
it('rests when Sonarr is down', async () => {
	sonarr.looked = [];
	sonarr.down = true;
	for (let i = 0; i < 6; i++) expect(await cover(7304)).toBe(404);
	expect(sonarr.looked).toHaveLength(3);
});
it.skipIf(!CHROME)('has the title where there is no picture', { timeout: 60_000 }, async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/search?q=plain`);
		const tile = (name: string) => page.locator('li').filter({ hasText: name }).locator('.none');
		// One that was looked for, and one where nobody has to look.
		await expect.poll(() => tile('Plain Nothing').innerText()).toBe('Plain Nothing');
		expect(await tile('Plain Movie').innerText()).toBe('Plain Movie');
		expect(await tile('Plain Sailing').count()).toBe(0);
	} finally {
		await browser.close();
	}
});
