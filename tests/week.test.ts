import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor, visible, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, startStandIns, world } from './stand-ins.ts';

/** Coming this week: the logos of channels, and what can be watched already. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
const connect = (id: 'plex' | 'sonarr' | 'seerr') => owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
const MINUTE = 60_000;
/** Kitchen Rivals has season 2, episode 4 in Plex since yesterday, and Maple Street only one of two. */
const ep = (channel: string, extra: object = {}, show: object = {}) => ({
	title: 'The Long Way Round', seasonNumber: 2, episodeNumber: 4, airDateUtc: new Date(Date.now() + 2 * 86_400_000).toISOString(), overview: 'x',
	series: { title: 'Kitchen Rivals', tvdbId: 8201, network: channel, ...show }, ...extra
});
const guide = async (list: object[]) => {
	control.calendar = list;
	await connect('sonarr');
	await expect.poll(async () => (await owner.go('/')).html.includes('Coming this week</h2>')).toBe(true);
	await new Promise((r) => setTimeout(r, 400));
	const { html } = await owner.go('/');
	return visible(html).slice(visible(html).indexOf('Coming this week</h2>'));
};
const logos = (html: string) => [...html.matchAll(/<img src="(\/img\/new\/channel\/[^"]+)" alt="([^"]+)" title="([^"]+)"/g)].map((m) => m.slice(1).join(' | '));
const ready = (html: string) => wordsOf(html).includes('Ready to watch');

beforeAll(async () => {
	s = await startStandIns();
	world.library = { '/tv/9201': 'en' };
	world.networks = { 9201: [{ id: 1, name: 'Nordic Nine', logoPath: '/nine.png' }, { id: 2, name: 'Bay Television', logoPath: '/bay.png' }, { id: 3, name: 'Plain', logoPath: null }] };
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	for (const id of ['plex', 'seerr'] as const) await connect(id);
	for (let i = 0; i < 100 && (await owner.go('/title/201')).status !== 200; i++) await new Promise((r) => setTimeout(r, 100));
}, 60_000);
afterAll(async () => {
	control.calendar = null;
	Object.assign(world, { library: {}, networks: {} });
	await app?.stop();
	s?.close();
});

it('shows the logo of the channel Sonarr names, with its name for who can’t see it', async () => {
	// Once for a computer, once in the short line for phones.
	expect(logos(await guide([ep('Bay')]))).toEqual(Array(2).fill('/img/new/channel/bay.png | Bay | Bay'));
	expect(logos(await guide([ep('NORDIC NINE', {}, { tmdbId: 9201 })]))).toEqual(Array(2).fill('/img/new/channel/nine.png | NORDIC NINE | NORDIC NINE'));
});

it('keeps the name where no logo fits', async () => {
	for (const name of ['Plain', 'Ninety']) {
		const html = await guide([ep(name)]);
		expect(logos(html)).toEqual([]);
		expect(wordsOf(html)).toContain(name);
	}
});

/** Where the show is on by TMDB, looked up anew. */
const on = async (networks: [string, string | null][]) => {
	world.networks = { 9201: networks.map(([name, logoPath], i) => ({ id: i + 1, name, logoPath })) };
	await app.stop();
	const db = new DatabaseSync(join(app.config, 'home.db'));
	db.exec('DELETE FROM shows');
	db.close();
	await app.start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
};
it('never shows the logo of another channel', async () => {
	const usual = world.networks;
	await on([['Nordic Nine', null], ['Bay Kids', '/kids.png'], ['Streamflix', '/streamflix.png']]);
	for (const name of ['Nordic Nine', 'Bay', 'Streamflix+']) {
		const html = await guide([ep(name)]);
		expect(logos(html)).toEqual([]);
		expect(wordsOf(html)).toContain(name);
	}
	// With only one network the two mean the same, and the logo goes with its own name.
	await on([['Streamflix', '/streamflix.png']]);
	expect(logos(await guide([ep('Streamflix Max Originals')]))).toEqual(Array(2).fill('/img/new/channel/streamflix.png | Streamflix | Streamflix'));
	await on(usual[9201].map((n) => [n.name, n.logoPath]));
}, 60_000);

it('asks Seerr again about a show it looked up before logos were kept, and then no more', async () => {
	await app.stop();
	const db = new DatabaseSync(join(app.config, 'home.db'));
	expect(db.prepare('UPDATE shows SET networks = NULL WHERE id = 9201').run().changes).toBe(1);
	db.close();
	await app.start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await expect.poll(async () => logos(await guide([ep('Bay')])).length).toBe(2);
	const before = world.asked.length;
	await guide([ep('Bay')]);
	expect(world.asked.slice(before).filter((a) => String(a).includes('/tv/9201'))).toEqual([]);
});

it('says Ready to watch before an episode is on only when Sonarr has it too', async () => {
	expect(ready(await guide([ep('Bay', { hasFile: false })]))).toBe(false);
	expect(ready(await guide([ep('Bay', { hasFile: true })]))).toBe(true);
	// Once it was on, a copy that came another way counts.
	expect(ready(await guide([ep('Bay', { hasFile: false, airDateUtc: new Date(Date.now() - MINUTE).toISOString() })]))).toBe(true);
});

it.skipIf(!CHROME)('puts the name back when a logo doesn’t load', async () => {
	await guide([ep('Bay')]);
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
		await page.context().addCookies([...owner.cookies].map(([name, value]) => ({ name, value, url: app.url })));
		await page.goto(app.url);
		await expect.poll(() => page.locator('.when img[alt="Bay"]').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
		await page.route('**/img/new/channel/**', (r) => r.abort());
		await page.reload();
		await expect.poll(async () => page.locator('.when').first().innerText()).toMatch(/Bay/);
		expect(await page.locator('.when img').count()).toBe(0);
	} finally { await browser.close(); }
}, 30_000);
