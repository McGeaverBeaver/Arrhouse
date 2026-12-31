import { existsSync } from 'node:fs';
import { Server, type IncomingMessage } from 'node:http';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns } from './stand-ins.ts';

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
/** Questions about people and studios. A title that the mouse crosses on its way may load. */
const asked: string[] = [];
const emit = Server.prototype.emit;
beforeAll(async () => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const url = name === 'request' ? (rest[0] as IncomingMessage).url! : '';
		if (/^\/api\/v1\/(person|discover)\b/.test(url)) asked.push(url);
		return emit.call(this, name, ...rest) as never;
	} as typeof emit;
	s = await startStandIns();
	seerrState.requests = [];
	app = await new App({ PLEX_TV_URL: s.tv }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
}, 60_000);
afterAll(async () => {
	Server.prototype.emit = emit;
	await app?.stop();
	s?.close();
});

it.skipIf(!CHROME)('asks nothing about people until somebody presses a name', async () => {
	control.person = PEOPLE.friend;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1300, height: 1400 }, serviceWorkers: 'block' });
		await context.addCookies([...v.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		const passOver = async (which: string) => {
			await page.waitForSelector(which);
			await page.waitForTimeout(800);
			asked.length = 0;
			const spots = await page.$$eval(which, (list) => list.map((a) => ((r) => [r.x + 30, r.y + r.height / 2])(a.getBoundingClientRect())));
			for (const [x, y] of spots) {
				await page.mouse.move(x, y, { steps: 5 });
				await page.waitForTimeout(120);
			}
			await page.waitForTimeout(1000);
			expect(asked, which).toEqual([]);
			return spots.length;
		};
		await page.goto(`${app.url}/title/movie-501`);
		expect(await passOver('a.who')).toBeGreaterThan(3);
		// The results of a whole name, half a name, and the list under the search box.
		await page.goto(`${app.url}/search?q=ruth+hallam`);
		expect(await passOver('a[href="/person/71"]')).toBeGreaterThan(0);
		await page.goto(`${app.url}/search?q=ruth`);
		expect(await passOver('a.who')).toBe(2);
		await page.getByRole('combobox').fill('ruth ha');
		expect(await passOver('[role=option][href^="/person/"]')).toBe(2);
		// The headings on Home and what is on the pages behind them look things up as well, once somebody presses.
		await page.goto(app.url);
		await page.getByRole('link', { name: 'Popular right now' }).waitFor();
		expect(await passOver('.head h2 a')).toBeGreaterThan(2);
		await page.goto(`${app.url}/browse/popular?genre=28`);
		expect(await passOver('main nav a, .count a')).toBeGreaterThan(2);
		await page.goto(`${app.url}/search?q=ruth`);
		await page.getByRole('combobox').fill('ruth ha');
		await page.waitForSelector('[role=option][href="/person/71"]');
		// A press still opens the page.
		await page.click('[role=option][href="/person/71"]');
		await page.waitForURL('**/person/71');
		await page.getByRole('heading', { name: 'Ruth Hallam', exact: true }).waitFor();
	} finally {
		await browser.close();
	}
}, 60_000);
