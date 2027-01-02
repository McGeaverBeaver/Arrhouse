import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { arrShelf, movie } from './arr-shelf.ts';
import { KEYS } from './stand-ins.ts';

/** The three icons for the views stay next to each other on a phone, also when "Clear" is there. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let app: App;
let owner: Visitor;
let shelf: Awaited<ReturnType<typeof arrShelf>>;
beforeAll(async () => {
	shelf = await arrShelf('movie', KEYS.radarr, Array.from({ length: 13 }, (_, i) => movie(i + 1, `Reel ${i + 1}`)), []);
	app = await new App({}).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage?/save', { id: 'radarr', url: shelf.url, key: KEYS.radarr });
}, 60_000);
afterAll(async () => {
	await app?.stop();
	shelf?.close();
});
it.skipIf(!CHROME)('keeps the icons on one line', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const demo = await browser.newContext({ viewport: { width: 320, height: 800 } });
		await demo.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const search = await demo.newPage();
		await search.goto(`${app.url}/library?kind=movie&sort=size&q=reel`);
		const last = (await search.locator('.looks button').last().boundingBox())!;
		expect(last.x + last.width).toBeLessThanOrEqual(320);
		expect((await search.locator('.count p').boundingBox())!.height).toBeLessThan(50);
		await demo.close();
		for (const width of [430, 390, 360, 320]) {
			const context = await browser.newContext({ viewport: { width, height: 800 } });
			await context.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
			const page = await context.newPage();
			await page.goto(`${app.url}/library?kind=movie&genre=Drama`);
			await page.locator('.looks').waitFor();
			expect.soft(await page.locator('.looks button').evaluateAll((all) => new Set(all.map((b) => b.getBoundingClientRect().top)).size), String(width)).toBe(1);
			await page.getByRole('button', { name: 'List', exact: true }).focus();
			await page.keyboard.press('Enter');
			await page.locator('ul.list').waitFor();
			await page.waitForTimeout(300);
			expect.soft(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'the focus stays').toBe('List');
			await context.close();
		}
	} finally {
		await browser.close();
	}
}, 30_000);

it.skipIf(!CHROME)('leaves alone what somebody types while the view is being changed', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		for (const wait of [300, 900, 1600]) {
			const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
			await context.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
			const page = await context.newPage();
			await page.goto(`${app.url}/library?kind=movie`);
			await page.waitForLoadState('networkidle');
			await page.route(/\/view/, async (r) => {
				await new Promise((done) => setTimeout(done, wait));
				await r.continue();
			});
			await page.getByRole('button', { name: 'Overview', exact: true }).click();
			const field = page.getByRole('searchbox', { name: 'Find or add a title' });
			await field.click();
			await page.keyboard.type('Reel 12', { delay: 100 });
			await page.locator('ul.overview').waitFor();
			await expect.poll(() => new URL(page.url()).searchParams.get('q'), { timeout: 5000 }).toBe('Reel 12');
			await page.waitForTimeout(400);
			expect(await field.inputValue()).toBe('Reel 12');
			expect(await field.evaluate((f) => f === document.activeElement), String(wait)).toBe(true);
			await context.close();
		}
	} finally {
		await browser.close();
	}
}, 40_000);
