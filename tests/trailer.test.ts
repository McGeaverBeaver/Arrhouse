import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { App, shows, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** Trailers play in a popup. YouTube itself is played by a page that says what its player says. */
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const usual = world.videos;
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
let browser: Browser;
beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	world.titles = Array.from({ length: 20 }, (_, n) => worldTitle(20_000 + n, n % 2 ? 'movie' : 'tv', 'en'));
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	control.person = PEOPLE.friend;
	friend = new Visitor(app.url);
	await friend.go('/auth/login?with=authentik');
	if (CHROME) browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
}, 60_000);
afterEach(() => void (world.videos = usual));
afterAll(async () => {
	world.titles = [];
	await browser?.close();
	await app?.stop();
	s?.close();
});
const trailers = async (key: string) => JSON.parse((await friend.go(`/title/${key}/trailers`)).html) as string[];

it('names the trailers of a title, the likeliest first, and never anything odd', async () => {
	const video = (type: string, key: string, name = '', site = 'YouTube') => ({ site, type, key, name });
	world.videos = [
		video('Clip', 'clip'), video('Teaser', 'teaser', 'Official Teaser'), video('Trailer', 'described', 'Official Trailer (Audio Description)'), video('Trailer', 'x"><script>'), video('Trailer', 'elsewhere', '', 'Vimeo'),
		video('Trailer', 'plain', 'Trailer 2'), video('Trailer', 'official', 'Official Trailer'), video('Trailer', 'official', 'Official Trailer')
	];
	expect(await trailers('movie-20001')).toEqual(['official', 'plain', 'described']);
	world.videos = [video('Teaser', 'teaser')];
	expect(await trailers('tv-20002')).toEqual(['teaser']);
	world.videos = [];
	expect(await trailers('movie-20003')).toEqual([]);
	expect(shows((await friend.go('/title/movie-20003')).html, 'Find a trailer')).toBe(true);
	// A title in a library that isn't shared, and one that doesn't exist.
	expect(await trailers('99999')).toEqual([]);
	expect((await fetch(`${app.url}/title/movie-20001/trailers`, { redirect: 'manual' })).status).toBe(303);
});

/** What came to YouTube: the address and the site it says it's on. */
let asked: { url: string; referer: string }[] = [];
async function visit(options: { headers?: Record<string, string>; fails?: string[]; card?: number; width?: number; height?: number } = {}) {
	asked = [];
	const context: BrowserContext = await browser.newContext({ viewport: { width: options.width ?? 1280, height: options.height ?? 800 }, serviceWorkers: 'block' });
	await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	await context.route(/^https:\/\/www\.youtube(-nocookie)?\.com\//, async (r) => {
		const url = new URL(r.request().url());
		asked.push({ url: url.origin + url.pathname, referer: (await r.request().allHeaders()).referer ?? '' });
		const fails = options.fails?.includes(url.pathname.split('/').at(-1)!);
		await r.fulfill({ contentType: 'text/html', body: `<body style="background:#234;color:#fff">Playing<script>addEventListener('message', (e) => { if (JSON.parse(e.data).event === 'listening') parent.postMessage(JSON.stringify({ event: '${fails ? 'onError' : 'onReady'}', info: 150 }), '*'); });</script>` });
	});
	const extra = options.headers;
	if (extra) await context.route(`${app.url}/**`, async (r) => {
		if (r.request().resourceType() !== 'document') return r.fallback();
		const answer = await r.fetch();
		const had = answer.headers();
		await r.fulfill({ response: answer, headers: { ...had, ...extra, 'content-security-policy': [had['content-security-policy'], extra['content-security-policy']].filter(Boolean).join(', ') } });
	});
	const page = await context.newPage();
	await page.goto(`${app.url}/browse/popular`);
	await page.waitForTimeout(500);
	await page.locator('.grid a').nth(options.card ?? 0).click();
	return { context, page, popup: page.locator('dialog[open]').last() };
}

it.skipIf(!CHROME)('plays the trailer on the page, and stops when it is closed', async () => {
	const { context, page } = await visit({ card: 3 });
	await page.getByRole('button', { name: /^Trailer: / }).waitFor();
	expect(asked).toEqual([]);
	await page.getByRole('button', { name: /^Trailer: / }).click();
	const frame = page.locator('iframe');
	await expect.poll(() => page.frameLocator('iframe').locator('body').innerText()).toBe('Playing');
	// Without the name of the site YouTube says "error 153".
	expect(asked).toEqual([{ url: 'https://www.youtube-nocookie.com/embed/abc_123-x', referer: `${app.url}/` }]);
	expect(await page.getByRole('button', { name: 'Full screen' }).count()).toBe(0);
	await page.getByRole('button', { name: 'Close' }).last().click();
	await expect.poll(() => frame.count()).toBe(0);
	// Back in the preview.
	expect(await page.getByRole('link', { name: 'Go to the movie' }).isVisible()).toBe(true);
	await page.getByRole('link', { name: 'Go to the movie' }).click();
	await page.getByRole('button', { name: /^Watch the trailer/ }).click();
	await expect.poll(() => page.frameLocator('iframe').locator('body').innerText()).toBe('Playing');
	await context.close();
}, 30_000);

it.skipIf(!CHROME)('opens the preview from the top of Home and every row of posters', async () => {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
	await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const page = await context.newPage();
	await page.goto(app.url);
	// The big movie at the top, and in a new tab its own page.
	const top = page.getByRole('link', { name: 'More about it' });
	const [tab] = await Promise.all([context.waitForEvent('page'), top.click({ modifiers: ['ControlOrMeta'] })]);
	expect(new URL(tab.url()).pathname).toBe(await top.getAttribute('href'));
	await tab.close();
	await top.click();
	const big = page.locator('dialog[open]');
	await big.getByRole('heading', { name: 'The Long Tide', exact: true }).waitFor();
	expect(new URL(page.url()).pathname).toBe('/');
	for (const word of ['Ready to watch', 'Play in', 'Go to the movie']) expect(await big.innerText()).toContain(word);
	await page.keyboard.press('Escape');
	await expect.poll(() => big.count()).toBe(0);
	for (const [row, more] of [['New movies', 'Go to the movie'], ['New episodes', 'Go to the show']]) {
		const card = page.locator('section', { has: page.getByRole('heading', { name: row, exact: true }) }).locator('li a').first();
		const name = await card.locator('h3').innerText();
		await card.click();
		const popup = page.locator('dialog[open]');
		await popup.getByRole('heading', { name, exact: true }).waitFor();
		expect(new URL(page.url()).pathname).toBe('/');
		const words = await popup.innerText();
		for (const word of ['Ready to watch', 'Play in', more]) expect(words).toContain(word);
		expect(words).not.toContain('Request');
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/home-${row.slice(4)}.png` });
		const to = await card.getAttribute('href');
		await popup.getByRole('link', { name: more }).click();
		await expect.poll(() => new URL(page.url()).pathname).toBe(to);
		await page.goBack();
	}
	await context.close();
}, 30_000);

it.skipIf(!CHROME)('tries another trailer when one only plays on YouTube, and says so when none does', async () => {
	world.videos = ['one', 'two'].map((key) => ({ site: 'YouTube', type: 'Trailer', key }));
	for (const fails of [['one'], ['one', 'two']]) {
		// What Seerr says of a title is kept, so each time it's one that no test looked at before.
		const { context, page } = await visit({ fails, card: 4 + fails.length });
		await page.getByRole('button', { name: /^Trailer: / }).click();
		await expect.poll(() => asked.map((a) => a.url.split('/').at(-1))).toEqual(['one', 'two']);
		expect(await page.getByText('This trailer only plays on YouTube.').count()).toBe(0);
		if (fails.length === 2) {
			await page.getByText('This trailer only plays on YouTube.').waitFor();
			expect(await page.getByRole('link', { name: 'Open on YouTube' }).getAttribute('href')).toBe(`https://www.youtube.com/watch?v=two`);
		}
		await context.close();
	}
}, 30_000);

it.skipIf(!CHROME)('works behind a proxy with a strict header of its own', async () => {
	// This one allows youtube.com and not its other name, and keeps others from filling the screen.
	const one = await visit({ headers: { 'content-security-policy': "frame-src 'self' https://*.youtube.com", 'permissions-policy': 'fullscreen=(self)' } });
	await one.page.getByRole('button', { name: /^Trailer: / }).click();
	await expect.poll(() => one.page.frameLocator('iframe').locator('body').innerText()).toBe('Playing');
	expect(asked.map((a) => new URL(a.url).host)).toEqual(['www.youtube.com']);
	await one.page.getByRole('button', { name: 'Full screen' }).click();
	await expect.poll(() => one.page.evaluate(() => document.fullscreenElement?.className.includes('screen'))).toBe(true);
	await one.context.close();
	const none = await visit({ headers: { 'content-security-policy': "frame-src 'self'" } });
	await none.page.getByRole('button', { name: /^Trailer: / }).click();
	await none.page.getByText('This trailer only plays on YouTube.').waitFor();
	expect(asked).toEqual([]);
	await none.context.close();
}, 30_000);

it.skipIf(!CHROME)('fits on every screen', async () => {
	for (const [width, height] of [[390, 800], [800, 360], [1280, 700], [2560, 1300]] as const) {
		const { context, page } = await visit({ width, height });
		await page.getByRole('button', { name: /^Trailer: / }).click();
		await page.waitForTimeout(600);
		if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/trailer-${width}.png` });
		const box = (await page.locator('iframe').boundingBox())!;
		expect(box.width / box.height).toBeCloseTo(16 / 9, 1);
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(width);
		const end = (await page.getByRole('link', { name: 'Open on YouTube' }).boundingBox())!;
		expect(end.y + end.height).toBeLessThanOrEqual(height);
		await page.keyboard.press('Escape');
		if (process.env.SHOTS) {
			await page.waitForTimeout(300);
			await page.screenshot({ path: `${process.env.SHOTS}/peek-${width}.png` });
		}
		await context.close();
	}
}, 30_000);
