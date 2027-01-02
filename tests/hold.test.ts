import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, startStandIns } from './stand-ins.ts';

/** With a finger a row has to be held before it moves, in every list. A swipe only scrolls the page. */
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let browser: Browser;
let boss: Visitor;
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#48c" d="M2 2h20v20H2z"/></svg>';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins' });
	for (const id of ['plex', 'seerr'] as const) await v.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	for (let n = 1; n <= 14; n++) await v.post('/manage/apps?/save', { id: '0', name: `App ${n}`, url: `https://a${n}.example.com`, who: 'everyone', icon: new File([ICON], 'i.svg') });
	control.person = PEOPLE.admin;
	boss = new Visitor(app.url);
	await boss.go('/auth/login?with=authentik');
	browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
}, 60_000);
afterAll(async () => {
	await browser?.close();
	await app?.stop();
	s?.close();
});

async function phone(path: string) {
	const context = await browser.newContext({ viewport: { width: 390, height: 700 }, serviceWorkers: 'block', hasTouch: true, isMobile: true });
	await context.addCookies([...boss.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const page = await context.newPage();
	await page.goto(app.url + path);
	await page.waitForLoadState('networkidle');
	await wait(300);
	const cdp = await context.newCDPSession(page);
	const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
	/** Rests for so long, goes there in steps, and stays there for so long. */
	const finger = async (x: number, from: number, to: number, rest: number, stay = 0, steps = 12) => {
		await send('touchStart', x, from);
		await wait(rest);
		for (let i = 1; i <= steps; i++) {
			await send('touchMove', x, from + ((to - from) * i) / steps);
			await wait(16);
		}
		await wait(stay);
		await send('touchEnd');
		await wait(350);
	};
	return { page, context, send, finger, top: () => page.evaluate(() => scrollY) };
}
const order = (page: Page) => page.locator('main ol > li').evaluateAll((all) => all.map((r) => r.querySelector('.name')?.textContent ?? '-'));

it.skipIf(!CHROME).each([['the rows of Home', '/settings/home'], ['the default Home', '/manage/home'], ['the menu', '/settings/menu'], ['the order of the apps', '/manage/apps/arrange'], ['the Apps page', '/apps?arrange']])('scrolls %s with a swipe, and moves a row that is held', async (_, path) => {
	const { page, context, send, finger, top } = await phone(path);
	try {
		const first = await order(page);
		expect(first.length).toBeGreaterThan(8);
		/** The second row near the top of the screen, with room to scroll on. */
		const start = async () => {
			await page.evaluate(() => scrollTo({ top: document.querySelectorAll('main ol > li')[1].getBoundingClientRect().top + scrollY - 125, behavior: 'instant' }));
			await wait(300);
			return top();
		};
		const row = async (n: number) => (await page.locator('main ol > li').nth(n).boundingBox())!;
		// On the handle and on the name.
		for (const x of [30, 110]) {
			const from = await start();
			const at = (await row(4)).y + 20;
			await finger(x, at, at - 150, 0);
			await wait(300);
			expect(await top()).toBeGreaterThan(from + 30);
			const back = await top();
			// A short rest isn't a hold.
			await finger(x, 250, 450, 120);
			await wait(300);
			expect(await top()).toBeLessThan(back);
			expect(await order(page)).toEqual(first);
		}
		// Held without moving it, nothing changes, and neither does a tap.
		await start();
		const [a, b] = [await row(2), await row(4)];
		await finger(110, a.y + 20, a.y + 20, 600, 0, 1);
		await finger(110, a.y + 20, a.y + 20, 20, 0, 1);
		expect(await order(page)).toEqual(first);
		// Held and moved.
		await send('touchStart', 110, a.y + 20);
		await wait(500);
		expect(await page.locator('main ol > li.held').count()).toBe(1);
		await send('touchEnd');
		const before = await top();
		await finger(110, a.y + 20, b.y + b.height - 6, 500);
		const moved = first.toSpliced(2, 1).toSpliced(4, 0, first[2]);
		expect(await order(page)).toEqual(moved);
		expect(await top()).toBe(before);
		expect(await page.locator('main ol > li.held').count()).toBe(0);
		// To the edge of the screen: the page comes along, and it can go further than what was in sight.
		const c = await row(2);
		await finger(110, c.y + 20, 690, 500, 2500);
		expect(await top()).toBeGreaterThan(before + 30);
		const now = await order(page);
		expect(now.indexOf(moved[2])).toBeGreaterThan(6);
		expect(now.filter((n) => n !== moved[2])).toEqual(moved.filter((n) => n !== moved[2]));
		// And it scrolls again afterwards.
		const low = await top();
		await finger(110, 250, 450, 0);
		await wait(300);
		expect(await top()).toBeLessThan(low);
		expect(await order(page)).toEqual(now);
	} finally { await context.close(); }
}, 60_000);

it.skipIf(!CHROME).each([['the menu', '/settings/menu'], ['the order of the apps', '/manage/apps/arrange'], ['the Apps page', '/apps?arrange']])('moves a row of %s right away with a mouse, also by its picture', async (_, path) => {
	const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
	try {
		await context.addCookies([...boss.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(app.url + path);
		await page.waitForLoadState('networkidle');
		await wait(300);
		for (const part of ['.face img', '.name']) {
			const first = await order(page);
			const rows = page.locator('main ol > li').filter({ has: page.locator('.face img') });
			const name = await rows.first().locator('.name').textContent();
			const from = (await rows.first().locator(part).boundingBox())!;
			const to = (await rows.nth(2).boundingBox())!;
			await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
			await page.mouse.down();
			await page.mouse.move(from.x + from.width / 2, to.y + to.height - 6, { steps: 15 });
			await wait(100);
			expect(await page.locator('main ol > li.held').count()).toBe(1);
			await page.mouse.up();
			await wait(350);
			const at = first.indexOf(name!);
			expect(await order(page)).toEqual(first.toSpliced(at, 1).toSpliced(at + 2, 0, name!));
		}
	} finally { await context.close(); }
}, 60_000);
