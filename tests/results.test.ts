import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { chromium, type Browser } from 'playwright-core';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, startStandIns } from './stand-ins.ts';

let site: App;
let services: Awaited<ReturnType<typeof startStandIns>>;
let admin: Visitor;
let browser: Browser;
type Page = { list: { who: string }[]; total: number; show: number; page: number };
const page = async (query: string) => JSON.parse((await admin.go(`/manage/test/results${query}`)).html) as Page;
beforeAll(async () => {
	services = await startStandIns();
	site = await new App({}).start({ LOCAL_LOGIN: 'true' });
	admin = new Visitor(site.url);
	await admin.post('/auth/local', { code: site.code() });
	await admin.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-viewer': 'arrhouse-users', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-admins' });
	const db = new DatabaseSync(join(site.config, 'home.db'), { timeout: 5000 });
	const add = db.prepare("INSERT INTO tests (user_id, who, at, device, home, level, speed, slowest, idle, busy, missing) VALUES ('x', ?, ?, 'Windows', 1, 3, 90, 80, 12, 30, '')");
	for (let n = 1; n <= 43; n++) add.run(`Person ${n}`, Date.now() - (43 - n) * 60_000);
	db.close();
	browser = await chromium.launch({ executablePath: ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync), args: ['--no-sandbox', '--no-proxy-server'] });
}, 60_000);
afterAll(async () => {
	await browser.close();
	await site.stop();
	services.close();
});

it('gives one page of the latest results', async () => {
	const names = (p: Page) => p.list.map((r) => Number(r.who.slice(7)));
	expect(names(await page(''))).toEqual([43, 42, 41, 40, 39]);
	expect(names(await page('?show=10&page=2'))).toEqual([33, 32, 31, 30, 29, 28, 27, 26, 25, 24]);
	expect(names(await page('?show=5&page=9'))).toEqual([3, 2, 1]);
	expect(await page('?show=100')).toMatchObject({ total: 43, show: 100, page: 1, list: { length: 43 } });
	// What makes no sense gives a page that does.
	for (const [query, at] of [['?show=7&page=-3', 1], ['?show=1e9&page=99', 9], ['?page=x', 1], ['?page=1.9', 1]] as const) expect(await page(query)).toMatchObject({ show: 5, page: at });
	control.person = PEOPLE.friend;
	const friend = new Visitor(site.url);
	await friend.go('/');
	expect((await friend.go('/manage/test/results')).status).toBe(403);
	expect((await fetch(`${site.url}/manage/test/results`, { redirect: 'manual' })).status).toBe(303);
});

it('turns pages without loading the page again', async () => {
	const context = await browser.newContext({ viewport: { width: 412, height: 900 }, serviceWorkers: 'block' });
	await context.addCookies([...admin.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: site.url })));
	const p = await context.newPage();
	await p.goto(`${site.url}/manage/test`);
	const rows = p.locator('.results > li');
	const said = p.locator('.pages [role=status]');
	expect(await rows.count()).toBe(5);
	expect(await said.textContent()).toBe('1 to 5 of 43');
	expect(await p.getByRole('button', { name: 'Newer results' }).isDisabled()).toBe(true);
	let loads = 0;
	p.on('request', (r) => { if (/__data\.json/.test(r.url())) loads++; });
	await p.getByRole('button', { name: 'Older results' }).click();
	await expect.poll(() => said.textContent()).toBe('6 to 10 of 43');
	await p.locator('.pages select').selectOption('25');
	await expect.poll(() => said.textContent()).toBe('1 to 25 of 43');
	await p.getByRole('button', { name: 'Older results' }).click();
	await expect.poll(() => said.textContent()).toBe('26 to 43 of 43');
	expect(await rows.count()).toBe(18);
	expect(await p.getByRole('button', { name: 'Older results' }).isDisabled()).toBe(true);
	expect(loads).toBe(0);
	expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
	if (process.env.SHOTS) {
		await p.locator('.pages').scrollIntoViewIfNeeded();
		for (const w of [412, 1440]) {
			await p.setViewportSize({ width: w, height: 900 });
			await p.goto(`${site.url}/manage/test`);
			await p.evaluate(() => scrollTo(0, 1e6));
			await p.waitForTimeout(400);
			await p.screenshot({ path: `${process.env.SHOTS}/res-${w}.png` });
			await p.goto(`${site.url}/manage/sign-in`);
			await p.getByText('Local login', { exact: true }).last().scrollIntoViewIfNeeded();
			await p.screenshot({ path: `${process.env.SHOTS}/sig-${w}.png` });
		}
	}
	await context.close();
}, 30_000);

it('shows people their own earlier results, and nobody else’s', async () => {
	control.person = PEOPLE.friend;
	const friend = new Visitor(site.url);
	await friend.go('/auth/login?with=authentik');
	expect(wordsOf((await friend.go('/settings/test')).html)).not.toContain('Your results');
	const db = new DatabaseSync(join(site.config, 'home.db'), { timeout: 5000 });
	const { id } = db.prepare("SELECT id FROM users WHERE role != 'admin' ORDER BY last_seen DESC").get() as { id: string };
	const add = db.prepare("INSERT INTO tests (user_id, who, at, device, home, level, speed, slowest, idle, busy, missing) VALUES (?, 'Somebody', ?, 'iPhone', 0, 4, ?, 80, 12, 30, '')");
	for (let n = 1; n <= 7; n++) add.run(id, Date.now() - (8 - n) * 3_600_000, 100 + n);
	db.close();
	const words = wordsOf((await friend.go('/settings/test')).html);
	expect(words).toContain('Your results');
	expect(words).toContain('1 hour ago');
	expect(words).not.toContain('Person 4');
	const mine = async (query: string) => JSON.parse((await friend.go(`/settings/test/results${query}`)).html) as Page & { list: { speed: number }[] };
	expect(await mine('?show=5&page=2')).toMatchObject({ total: 7, page: 2, list: [{ speed: 102 }, { speed: 101 }] });
	expect((await mine('?show=100')).list.every((r) => r.who === 'Somebody')).toBe(true);
	expect((await page('?show=100')).total).toBe(50);
	expect((await fetch(`${site.url}/settings/test/results`, { redirect: 'manual' })).status).toBe(303);

	const context = await browser.newContext({ viewport: { width: 412, height: 900 }, serviceWorkers: 'block' });
	await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: site.url })));
	const p = await context.newPage();
	await p.goto(`${site.url}/settings/test`);
	await p.waitForTimeout(400);
	await p.getByRole('button', { name: 'Older results' }).click();
	await expect.poll(() => p.locator('.pages [role=status]').textContent()).toBe('6 to 7 of 7');
	if (process.env.SHOTS) for (const w of [412, 1440]) {
		await p.setViewportSize({ width: w, height: 900 });
		await p.goto(`${site.url}/settings/test`);
		await p.waitForTimeout(500);
		await p.screenshot({ path: `${process.env.SHOTS}/mine-${w}.png`, fullPage: true });
	}
	await context.close();
}, 30_000);

it('says whether local login is on, and how to change that', async () => {
	const words = async () => wordsOf((await admin.go('/manage/sign-in')).html);
	expect(await words()).toMatch(/Local login\s*To turn it off, set LOCAL_LOGIN to false and restart the container\.\s*On/);
	expect(await words()).not.toContain('Emergency');
	await site.stop();
	await site.start({ LOCAL_LOGIN: 'false' });
	control.person = PEOPLE.admin;
	admin = new Visitor(site.url);
	await admin.go('/');
	expect(await words()).toMatch(/Local login\s*To turn it on, set LOCAL_LOGIN to true and restart the container\.\s*Off/);
});
