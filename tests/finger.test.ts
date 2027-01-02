import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, plays, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** What a finger does on the filters, and what fits on the screen. */
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
let boss: Visitor;
const usual = plays.history;
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	world.titles = Array.from({ length: 300 }, (_, n) => ({ ...worldTitle(20_000 + n, n % 3 ? 'movie' : 'tv', 'en'), genreIds: [n % 2 ? 28 : 18] }));
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	await v.post('/manage?/save', { id: 'tautulli', url: s.tautulli, key: KEYS.tautulli });
	friend = await as(PEOPLE.friend);
	boss = await as(PEOPLE.admin);
}, 60_000);
beforeEach(() => void (world.browsed = []));
afterAll(async () => {
	Object.assign(world, { titles: [], library: {}, asked: [], browsed: [] });
	plays.history = usual;
	await app?.stop();
	s?.close();
});

const phone = async (width: number, height: number, touch: boolean) => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', hasTouch: touch, isMobile: touch });
	await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	return { browser, context, page: await context.newPage() };
};

it('leaves the sliders alone when a finger scrolls the popup from their line', async () => {
	const { browser, context, page } = await phone(390, 800, true);
	try {
		await page.goto(`${app.url}/browse/popular`);
		await page.waitForTimeout(700);
		await page.getByRole('button', { name: /^Filters/ }).tap();
		await page.getByRole('button', { name: /^More filters/ }).tap();
		await page.waitForTimeout(700);
		const popup = page.locator('dialog[open]');
		const score = popup.getByRole('group', { name: 'Score' });
		await score.evaluate((e) => e.scrollIntoView({ block: 'center' }));
		await page.waitForTimeout(300);
		const line = (await score.locator('.line').boundingBox())!;
		const cdp = await context.newCDPSession(page);
		const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: line.x + line.width * 0.7, y }] });
		const y = line.y + 22;
		await touch('touchStart', y);
		for (let i = 1; i <= 12; i++) {
			await touch('touchMove', y - i * 8);
			await page.waitForTimeout(16);
		}
		await touch('touchEnd');
		await page.waitForTimeout(400);
		expect(Math.abs((await score.locator('.line').boundingBox())!.y - line.y)).toBeGreaterThan(20);
		expect([await popup.getByLabel('Score, from').inputValue(), await popup.getByLabel('Score, to').inputValue()]).toEqual(['0', '10']);
		// Sideways it drags the nearest handle, and a tap puts it there.
		const now = (await score.locator('.line').boundingBox())!;
		const at = (part: number) => ({ x: now.x + 13 + (now.width - 26) * part, y: now.y + 22 });
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0.9)] });
		for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(0.9 - i * 0.02)] });
		await touch('touchEnd');
		await page.touchscreen.tap(at(0.2).x, at(0.2).y);
		await expect.poll(async () => [await popup.getByLabel('Score, from').inputValue(), await popup.getByLabel('Score, to').inputValue()]).toEqual(['2', '7']);
		// A range smaller than a step, typed in the address, doesn't go below the lowest.
		await page.goto(`${app.url}/browse/popular?length=5-7`);
		await page.waitForTimeout(500);
		await page.getByRole('button', { name: /^Filters/ }).tap();
		await page.getByRole('button', { name: /^More filters/ }).tap();
		await page.waitForTimeout(500);
		const length = popup.getByRole('group', { name: 'Length' });
		// Not under the button at the bottom.
		await length.evaluate((e) => e.scrollIntoView({ block: 'center' }));
		const box = (await length.locator('.line').boundingBox())!;
		await page.touchscreen.tap(box.x + 2, box.y + 22);
		await page.waitForTimeout(200);
		expect(await length.locator('input[type=hidden]').inputValue()).toMatch(/^\d+-\d+$/);
	} finally {
		await browser.close();
	}
}, 30_000);

it('keeps the pencil of a favorite on the screen, also with a long name', async () => {
	await friend.post('/browse/popular?/save', { name: 'Funny movies from the nineties for Friday', query: 'genre=28' });
	const { browser, page } = await phone(1280, 800, false);
	try {
		await page.goto(`${app.url}/browse/popular`);
		await page.waitForTimeout(700);
		await page.getByRole('button', { name: /^Favorites:/ }).click();
		const pencil = (await page.getByRole('button', { name: /^Edit Funny/ }).boundingBox())!;
		expect(pencil.x + pencil.width).toBeLessThanOrEqual(1280);
	} finally {
		await browser.close();
	}
}, 30_000);

it('can still be used to request something in a browser without scripts', async () => {
	// There the poster is a link to the title's own page, and that has a plain form.
	const { html } = await friend.go('/browse/popular?genre=28');
	const at = html.match(/href="(\/title\/movie-\d+)"/)![1];
	expect((await friend.go(at)).html).toContain('action="?/request"');
});
