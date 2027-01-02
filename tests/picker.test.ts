import { existsSync } from 'node:fs';
import { Server } from 'node:http';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, plays, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** Picking seasons in the preview of a show that isn't in the library. */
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
/** How long Seerr takes to take a request in. */
let wait = 0;
const emit = Server.prototype.emit;
Server.prototype.emit = function (this: Server, name: string, ...rest: any[]) {
	if (name === 'request' && wait && rest[0].method === 'POST' && rest[0].url === '/api/v1/request') return void setTimeout(() => emit.call(this, name, ...rest), wait) as never;
	return emit.call(this, name, ...rest) as never;
} as typeof emit;
beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	world.titles = Array.from({ length: 300 }, (_, n) => ({ ...worldTitle(20_000 + n, n % 3 ? 'movie' : 'tv', 'en'), genreIds: [n % 2 ? 28 : 18] }));
	(world.titles as { mediaType: string; name?: string }[]).filter((t) => t.mediaType === 'tv')[5].name = 'The Extraordinarily Long and Winding Story of a Lighthouse Keeper, a Baker and Everyone Who Ever Crossed the Harbour Between Them';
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
	Server.prototype.emit = emit;
	Object.assign(world, { titles: [], library: {}, asked: [], browsed: [] });
	plays.history = usual;
	await app?.stop();
	s?.close();
});

const visit = async (width: number, height: number) => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' });
	await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const page = await context.newPage();
	const look = async (nth: number) => {
		await page.goto(`${app.url}/browse/popular?kind=tv&sort=title`);
		await page.waitForTimeout(600);
		await page.locator('.grid a[href^="/title/tv-"]').nth(nth).click();
		await page.waitForTimeout(300);
	};
	const popup = page.locator('dialog[open]');
	return { browser, page, popup, look, ask: popup.getByRole('button', { name: /^Request/ }) };
};

it('shows the button that sends the request once the seasons are there', async () => {
	for (const [width, height] of [[1280, 720], [1440, 790], [390, 664], [360, 600], [1280, 600], [412, 915]] as const) {
		const { browser, page, popup, look, ask } = await visit(width, height);
		try {
			await look(5);
			await ask.click();
			await popup.getByRole('radio', { name: /^Start with seasons 1 and 2/ }).waitFor();
			await page.waitForTimeout(500);
			if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ways-${width}-${height}.png` });
			expect((await ask.boundingBox())!.y + (await ask.boundingBox())!.height, `${width} by ${height}`).toBeLessThanOrEqual(height);
			await popup.getByRole('button', { name: /^Choose seasons/ }).click();
			await popup.getByRole('checkbox', { name: 'All seasons' }).waitFor();
			await page.waitForTimeout(500);
			const [button, sheet] = [(await ask.boundingBox())!, (await popup.boundingBox())!];
			expect(button.y + button.height, `${width} by ${height}`).toBeLessThanOrEqual(sheet.y + sheet.height);
		} finally {
			await browser.close();
		}
	}
}, 30_000);

it('keeps that button in sight under a very long name too', async () => {
	for (const [width, height] of [[390, 800], [320, 568]] as const) {
		const { browser, page, popup, ask } = await visit(width, height);
		try {
			await page.goto(`${app.url}/browse/popular?kind=tv&sort=title`);
			await page.waitForTimeout(600);
			await page.locator('.grid a[href^="/title/tv-"]').filter({ hasText: 'Extraordinarily' }).first().click();
			await page.waitForTimeout(300);
			await ask.click();
			await popup.getByRole('radio', { name: /^Start with seasons 1 and 2/ }).waitFor();
			await page.waitForTimeout(500);
			if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ways-${width}-${height}.png` });
			expect((await ask.boundingBox())!.y + (await ask.boundingBox())!.height, `${width} by ${height}`).toBeLessThanOrEqual(height);
			await popup.getByRole('button', { name: /^Choose seasons/ }).click();
			await popup.getByRole('checkbox', { name: 'All seasons' }).waitFor();
			await page.waitForTimeout(500);
			if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/long-${width}.png` });
			const [button, sheet] = [(await ask.boundingBox())!, (await popup.boundingBox())!];
			expect(button.y + button.height, `${width} by ${height}`).toBeLessThanOrEqual(sheet.y + sheet.height);
		} finally {
			await browser.close();
		}
	}
}, 30_000);

it('puts the focus on the first choice', async () => {
	const { browser, page, look, ask } = await visit(1280, 900);
	try {
		await look(6);
		await ask.focus();
		await page.keyboard.press('Enter');
		await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLInputElement).type), { timeout: 2000 }).toBe('radio');
	} finally {
		await browser.close();
	}
}, 30_000);

it('asks once for a show with one season, also when somebody presses again', async () => {
	const { browser, page, look, ask } = await visit(1280, 900);
	try {
		await page.route('**/seasons', (r) => r.fulfill({ json: { room: { itself: true, had: [], show: 0, left: null }, seasons: [{ number: 1, name: 'Season 1', episodes: 8, text: '', canRequest: true, pick: false, year: '2024' }] } }));
		await look(7);
		wait = 900;
		const before = seerrState.requests.length;
		await ask.click();
		await page.waitForTimeout(250);
		await ask.click({ timeout: 300 }).catch(() => undefined);
		await page.waitForTimeout(3000);
		expect(seerrState.requests.length - before).toBe(1);
	} finally {
		wait = 0;
		await browser.close();
	}
}, 30_000);
