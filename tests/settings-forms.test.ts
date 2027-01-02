import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, type Browser } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, shows, Visitor } from './app.ts';
import { control, KEYS, startStandIns } from './stand-ins.ts';

/** Forms the way a browser sends them, with Enter and without JavaScript. */
const LOGO = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>');
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let robin: Visitor;
let browser: Browser;
const page = async (javaScriptEnabled: boolean) => {
	const ctx = await browser.newContext({ javaScriptEnabled });
	await ctx.addCookies([...robin.cookies].map(([name, value]) => ({ name, value, url: app.url })));
	return ctx.newPage();
};
const db = () => new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await app.stop();
	await app.start();
	control.person = { sub: 'u-robin', name: 'Robin Reed', email: 'robin@example.com', groups: ['arrhouse-admins'] };
	robin = new Visitor(app.url);
	await robin.go('/');
	browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server'] });
}, 60_000);
afterAll(async () => { await browser.close(); await app.stop(); services.close(); });

it('Enter in the site name saves it, and leaves the logo alone', async () => {
	await robin.post('/manage/appearance?/save', { name: 'One', accent: '#88ccff', logo: new File([LOGO], 'l.svg') });
	const p = await page(true);
	await p.goto(`${app.url}/manage/appearance`);
	await p.waitForTimeout(500);
	await p.locator('input[name=name]').fill('Two');
	await p.locator('input[name=name]').press('Enter');
	await p.waitForTimeout(900);
	expect(await p.locator('img[alt="Current logo"]').getAttribute('src')).toMatch(/^\/logo/);
	await p.reload();
	expect(await p.locator('input[name=name]').inputValue()).toBe('Two');
}, 30_000);
it('the button for the original logo still works, and keeps the name', async () => {
	for (const script of [true, false]) {
		await robin.post('/manage/appearance?/save', { name: 'Two', accent: '#88ccff', logo: new File([LOGO], 'l.svg') });
		const p = await page(script);
		await p.goto(`${app.url}/manage/appearance`);
		await p.getByRole('button', { name: 'Use the original logo' }).click();
		await p.getByText('The original logo is back.').waitFor();
		expect(await p.locator('img[alt="Current logo"]').getAttribute('src')).not.toMatch(/^\/logo\//);
		expect(await p.locator('input[name=name]').inputValue()).toBe('Two');
	}
}, 30_000);
it('shows a new background in the preview before it is saved, also from a photo that is too big to send', async () => {
	// Noise can't be made small, so this is many times what the server takes.
	const photo = await sharp(randomBytes(3200 * 2000 * 3), { raw: { width: 3200, height: 2000, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
	expect(photo.length).toBeGreaterThan(5_000_000);
	const p = await page(true);
	await p.goto(`${app.url}/manage/appearance`);
	const frame = p.frameLocator('iframe[title$="phone"]');
	await frame.locator('.wall').waitFor({ state: 'attached' });
	const input = p.locator('input[name=background]');
	await input.setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('no picture') });
	await p.getByText('That picture can’t be read.').waitFor();
	await input.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo });
	await frame.locator('.photo[src^="data:image/jpeg"]').waitFor();
	await p.locator('input[name=name]').fill('Cinema');
	await frame.getByText('Welcome to Cinema').waitFor();
	await p.getByRole('checkbox', { name: 'Welcome on the sign-in page' }).uncheck();
	await frame.getByText('Welcome to Cinema').waitFor({ state: 'detached' });
	await p.getByRole('checkbox', { name: 'Welcome on the sign-in page' }).check();
	await p.getByRole('textbox', { name: 'What the hint says' }).fill('Ask Robin');
	await frame.getByText('Ask Robin').waitFor();
	await p.getByRole('checkbox', { name: 'Hint under the sign-in buttons' }).uncheck();
	await frame.locator('.hint').waitFor({ state: 'detached' });
	// Also in a tab of its own.
	const [tab] = await Promise.all([p.waitForEvent('popup'), p.getByRole('link', { name: 'See it full size' }).click()]);
	await tab.locator('.photo[src^="data:image/jpeg"]').waitFor();
	await p.getByRole('button', { name: 'Undo' }).click();
	await frame.locator('.wall').waitFor({ state: 'attached' });
	await input.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo });
	await p.getByRole('button', { name: 'Undo' }).waitFor();
	await p.getByRole('button', { name: 'Save' }).click();
	await p.getByText('Saved.').waitFor();
	await frame.locator('.photo[src^="/background"]').waitFor();
	expect(await input.evaluate((e: HTMLInputElement) => e.files!.length)).toBe(0);
	await p.getByRole('button', { name: 'Use the original background' }).click();
	await p.getByText('The original background is back.').waitFor();
	await frame.locator('.wall').waitFor({ state: 'attached' });
}, 60_000);
it('Enter in the name of an app saves it, and never removes it', async () => {
	const names = () => { const d = db(); const all = d.prepare('SELECT id, name FROM tiles').all() as { id: number; name: string }[]; d.close(); return all; };
	for (const [script, picture] of [[true, true], [true, false], [false, true], [false, false]]) {
		await robin.post('/manage/apps?/save', { name: 'Before', url: 'http://127.0.0.1:9/', who: 'everyone', ...(picture ? { icon: new File([LOGO], 'i.svg') } : {}) });
		const { id } = names().find((t) => t.name === 'Before')!;
		const p = await page(script);
		await p.goto(`${app.url}/manage/apps?app=${id}`);
		const name = p.locator('dialog input[name=name]');
		await name.fill('After');
		await name.press('Enter');
		await expect.poll(() => names().find((t) => t.id === id)?.name, { timeout: 5000 }).toBe('After');
		await p.goto(`${app.url}/manage/apps?app=${id}`);
		const bar = p.locator('dialog .bar');
		const yes = bar.getByRole('button', { name: 'Yes, remove it' });
		expect(await yes.isVisible()).toBe(false);
		// A double click on Remove takes nothing away, and Keep it brings the buttons back.
		await bar.getByText('Remove', { exact: true }).dblclick();
		await bar.getByRole('button', { name: 'Save' }).waitFor();
		expect(names().some((t) => t.id === id)).toBe(true);
		await bar.getByText('Remove', { exact: true }).click();
		await bar.getByText('Are you sure you want to remove After?').waitFor();
		expect(await bar.getByRole('button', { name: 'Save' }).isVisible()).toBe(false);
		await yes.click();
		await expect.poll(() => names().some((t) => t.id === id), { timeout: 5000 }).toBe(false);
	}
}, 60_000);
it('a connection and a service of the streaming test ask before they go, with Remove at the far right', async () => {
	await robin.post('/manage?/save', { id: 'sonarr', url: services.sonarr, key: KEYS.sonarr });
	await robin.post('/manage/test?/save', { name: 'Player', host: 'player.example.com', port: '443' });
	const p = await page(true);
	for (const width of [1440, 320]) for (const [at, open] of [['/manage?app=sonarr', ''], ['/manage/test', 'Player']]) {
		await p.setViewportSize({ width, height: 800 });
		await p.goto(app.url + at);
		await p.waitForTimeout(400);
		if (open) await p.getByRole('link', { name: open }).first().click();
		const bar = p.locator('dialog .bar');
		const remove = bar.locator('summary');
		await remove.waitFor();
		// Both at once, because the drawer slides in.
		expect(await remove.evaluate((e) => Math.abs(e.closest('.bar')!.getBoundingClientRect().right - e.getBoundingClientRect().right))).toBeLessThan(2);
		expect(await remove.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(194, 52, 28)');
		await remove.click();
		await bar.getByText('Are you sure').waitFor();
		if (process.env.SHOTS) await p.waitForTimeout(500);
		if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${open || 'sonarr'}-${width}.png` });
		if (width === 320) {
			await bar.getByRole('button', { name: 'Yes, remove it' }).click();
			await expect.poll(async () => shows((await robin.go(open ? at : '/manage/changes')).html, open || 'Removed the Sonarr connection'), { timeout: 5000 }).toBe(!open);
		} else {
			await remove.click();
			await bar.getByRole('button', { name: 'Save' }).waitFor();
		}
	}
}, 60_000);
it('without JavaScript people can see which backup they picked', async () => {
	const p = await page(false);
	await p.goto(`${app.url}/manage/backup`);
	const input = p.locator('form[action="?/check"] input[type=file]');
	await input.setInputFiles({ name: 'mine.arrhouse', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
	// Only the browser's own words name the file then, so they have to be visible.
	expect(await input.evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
}, 30_000);
it('lines about the streaming test that 1.0.6 to 1.0.17 wrote count as Connections', async () => {
	const old = ['Gave the streaming test an address of its own', 'Let the streaming test go the usual way'];
	const d = db();
	for (const line of old) d.prepare('INSERT INTO audit (at, who, action) VALUES (?, ?, ?)').run(Date.now(), 'Robin Reed', line);
	d.close();
	const { html } = await robin.go('/manage/changes?kind=Connections');
	for (const line of old) expect(html).toContain(line);
});
it('hides the logo in the menu only in an app window on a computer', async () => {
	await robin.post('/manage/apps?/save', { name: 'Notes', url: 'http://127.0.0.1:9/', who: 'everyone' });
	for (const [name, args, touch, shown] of [['tab', [], false, true], ['app', [`--app=${app.url}/health`], false, false], ['tablet', [`--app=${app.url}/health`], true, true]] as const) {
		// A real app window, because a page can't be told that it is in one.
		const ctx = await chromium.launchPersistentContext('', {
			executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--no-proxy-server', ...args],
			viewport: { width: 1320, height: 800 }, hasTouch: touch
		});
		await ctx.addCookies([...robin.cookies].map(([name, value]) => ({ name, value, url: app.url })));
		const p = ctx.pages()[0];
		await p.goto(`${app.url}/settings/device`);
		// A window of its own can take a moment to become one.
		await expect.poll(() => p.locator('header .brand').isVisible(), { timeout: 8000, message: name }).toBe(shown);
		if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/logo-${name}.png` });
		// Without it the menu starts where the page does.
		const from = await p.evaluate(() => document.querySelector('header .tab')!.getBoundingClientRect().left - parseFloat(getComputedStyle(document.querySelector('header')!).paddingLeft));
		if (shown) expect(from).toBeGreaterThan(40);
		else expect(Math.abs(from)).toBeLessThan(2);
		await ctx.close();
	}
}, 60_000);
