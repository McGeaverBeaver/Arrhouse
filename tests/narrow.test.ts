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
