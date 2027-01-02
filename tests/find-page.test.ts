import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, seerrState, startStandIns } from './stand-ins.ts';

/** The page with everything that was found: its tabs, its filters, and the three ways to look at it. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
let browser: Browser | undefined;
const CHROME = ['/usr/bin/google-chrome', '/opt/google/chrome/chrome', '/usr/bin/chromium'].find((p) => existsSync(p));

beforeAll(async () => {
	s = await startStandIns();
	seerrState.media.push({ id: 90, tmdbId: 503, mediaType: 'movie', status: 3, seasons: [], downloadStatus: [] });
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
afterAll(async () => {
	await browser?.close();
	await app?.stop();
	s?.close();
});

const see = it.skipIf(!CHROME);
const names = (page: Page) => page.locator('main ul.grid h3').allInnerTexts();
async function open<T>(at: string, work: (page: Page) => Promise<T>, width = 1400): Promise<T> {
	const context = await browser!.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
	try {
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		page.setDefaultTimeout(6000);
		const wrong: string[] = [];
		page.on('pageerror', (e) => wrong.push(e.message));
		await page.goto(app.url + at, { waitUntil: 'networkidle' });
		const found = await work(page);
		expect(wrong).toEqual([]);
		expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
		return found;
	} finally {
		await context.close();
	}
}

see('shows posters first, with tabs and filters that go together', async () => {
	await open('/search?q=har', async (page) => {
		const all = await names(page);
		expect(all).toEqual(expect.arrayContaining(['The Harp Maker', 'Hard Water', 'Harbourmouth']));
		// Both kinds stand side by side, so each says what it is.
		expect(await page.locator('main .pic').getByRole('img').count()).toBe(all.length);
		await page.getByRole('link', { name: 'Movies', exact: true }).click();
		await page.waitForURL(/kind=movie/);
		await expect.poll(() => names(page)).not.toContain('Harbourmouth');
		expect(await page.locator('main .pic').getByRole('img').count()).toBe(0);
		await page.getByRole('button', { name: 'Order:' }).click();
		await page.getByText('By title', { exact: true }).click();
		await page.waitForURL(/sort=title/);
		const sorted = await names(page);
		expect(sorted).toEqual([...sorted].sort((a, b) => a.localeCompare(b)));
		// The tab keeps the order, and Clear keeps the tab.
		await page.getByRole('link', { name: 'All', exact: true }).click();
		await page.waitForURL((u) => !u.searchParams.has('kind') && u.searchParams.get('sort') === 'title');
	});
});

see('shows only what isn’t in the library, and keeps what was asked for', async () => {
	const all = await open('/search?q=har', names);
	await open('/search?q=har', async (page) => {
		await page.getByRole('button', { name: 'Show:' }).click();
		await page.getByText('Not in the library', { exact: true }).click();
		await page.waitForURL(/where=not/);
		const left = await names(page);
		expect(left).toEqual(expect.arrayContaining(['The Harp Maker', 'Hard Water']));
		expect(left.length).toBeLessThan(all.length);
		for (const gone of all.filter((t) => !left.includes(t))) expect(['The Harp Maker', 'Hard Water']).not.toContain(gone);
		await page.goto(`${app.url}/search?q=har&where=asked`, { waitUntil: 'networkidle' });
		expect(await names(page)).toEqual(['Hard Water']);
		await page.goto(`${app.url}/search?q=har&where=here`, { waitUntil: 'networkidle' });
		expect([...left, ...(await names(page))].sort()).toEqual([...all].sort());
		await page.getByRole('link', { name: 'Clear', exact: true }).click();
		await expect.poll(async () => (await names(page)).length).toBe(all.length);
	});
});

see('puts a person first, with all their titles in the same list', async () => {
	await open('/search?q=ruth+hallam', async (page) => {
		await page.getByRole('link', { name: 'About Ruth Hallam' }).waitFor();
		expect(await names(page)).toEqual(expect.arrayContaining(['The Long Tide', 'Old Pier', 'Hard Water']));
		expect(await page.content()).not.toContain('Private Home Video');
		await page.goto(`${app.url}/search?q=ruth+hallam&where=not`, { waitUntil: 'networkidle' });
		expect(await names(page)).not.toContain('The Long Tide');
		expect(await names(page)).toContain('Old Pier');
	});
});

see('remembers the view in this browser, and keeps the buttons in the overview', async () => {
	await open('/search?q=har&kind=movie', async (page) => {
		await page.getByRole('button', { name: 'Overview' }).click();
		await page.getByRole('button', { name: /^Request/ }).first().waitFor();
		expect(new URL(page.url()).search).toBe('?q=har&kind=movie');
		await page.goto(`${app.url}/search?q=hard`, { waitUntil: 'networkidle' });
		expect(await page.getByRole('button', { name: 'Overview' }).getAttribute('aria-pressed')).toBe('true');
		await page.getByRole('button', { name: 'List' }).click();
		await expect.poll(() => page.locator('main ul.list li').count()).toBeGreaterThan(0);
	});
	// Nothing else gets into the cookie.
	expect((await friend.post('/search?/view', { view: 'constructor' })).status).toBe(400);
});

see('fits on a phone, and asks from a poster', async () => {
	await open('/search?q=harp', async (page) => {
		await page.getByRole('button', { name: /^Filters/ }).click();
		await page.getByRole('button', { name: 'Genre:' }).waitFor();
		await page.getByRole('link', { name: 'The Harp Maker' }).first().click();
		await page.locator('dialog[open]').getByRole('button', { name: /^Request/ }).click();
		await expect.poll(() => seerrState.requests.map((r) => r.media.tmdbId)).toContain(501);
	}, 390);
});

see('asks what somebody meant only when nothing is called that', async () => {
	const meant = (q: string) => open(`/search?q=${encodeURIComponent(q)}`, (page) => page.getByRole('heading', { name: 'Did you mean one of these?' }).count());
	// The first is outside the library only, and close to something in it.
	for (const q of ['Hard Water', 'har', 'ruth hall']) expect(await meant(q), q).toBe(0);
	expect(await meant('hrad watre')).toBe(1);
});
it('says nothing about somebody’s titles that aren’t shared', async () => {
	// She is in it, and it's in a library of somebody else. Her own page leaves it out too.
	const { html } = await friend.go('/search/__data.json?q=ruth%20hallam');
	expect(html).toContain('"Ruth Hallam"');
	expect(html).not.toContain('Private Home Video');
	expect(html).not.toContain('movie-9301');
});
