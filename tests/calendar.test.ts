import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, startStandIns } from './stand-ins.ts';

/** A whole month of what is coming, and of what was on. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
const now = new Date();
/** The middle of a month, so the days around it are never in two of them. */
const mid = (offset: number, day = 15) => new Date(now.getFullYear(), now.getMonth() + offset, day, 20).toISOString();
const ep = (at: string, title: string, tvdbId: number, extra: object = {}) => ({ title: 'The Long Way Round', seasonNumber: 2, episodeNumber: 4, airDateUtc: at, overview: 'x', series: { title, tvdbId, network: 'Bay' }, ...extra });
const name = (offset: number) => new Date(now.getFullYear(), now.getMonth() + offset, 1).toLocaleDateString('en-US', { month: 'long' });
const at = (offset: number) => { const d = new Date(now.getFullYear(), now.getMonth() + offset, 1); return `/calendar?month=${d.getFullYear()}-${d.getMonth() + 1}`; };

beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	expect((await owner.go('/calendar')).status).toBe(404);
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'sonarr', 'radarr'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	for (let i = 0; i < 100 && (await owner.go('/title/201')).status !== 200; i++) await new Promise((r) => setTimeout(r, 100));
}, 60_000);
beforeEach(async () => {
	control.down.sonarr = false;
	control.calendar = [
		ep(mid(1), 'Kitchen Rivals', 8201), ep(mid(1), 'Hidden Show', 1), ep(mid(1), 'Maple Street', 8204), ep(mid(1), 'Little Foxes', 8202), ep(mid(1), 'Maple Street', 8204, { episodeNumber: 5 }),
		ep(mid(1, 20), 'Little Foxes', 8202, { episodeNumber: 7 }), ep(mid(-1), 'Maple Street', 8204, { episodeNumber: 1 })
	];
	control.films = [{ title: 'Private Home Video', tmdbId: 9301, digitalRelease: mid(1) }, { title: 'Deep Field', tmdbId: 503, digitalRelease: mid(1) }];
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
}, 30_000);
afterAll(async () => {
	control.calendar = control.films = null;
	control.down.sonarr = false;
	await app?.stop();
	s?.close();
});

it('shows whole weeks, and only what somebody may see', async () => {
	control.person = PEOPLE.friend;
	const friend = new Visitor(app.url);
	await friend.go('/auth/login?with=authentik');
	const { html } = await friend.go(at(1));
	const days = html.match(/aria-label="\w+, \w+ \d+, (\d+|nothing) new"/g)!;
	expect(days.length % 7).toBe(0);
	expect(days[0]).toContain('Sunday');
	const words = wordsOf(html);
	expect(words).toContain(name(1));
	expect(words).toContain('Kitchen Rivals');
	expect(html).not.toContain('Hidden Show');
	// What is in a library that isn't shared with them stays hidden, and what is nowhere yet is there.
	expect(words).toContain('Deep Field');
	expect(html).not.toContain('Private Home Video');
	expect((await owner.go(at(1))).html).toContain('Private Home Video');
	// Two episodes of one evening are one line.
	expect(html).toContain('S2 E4–5');
	expect(html).toContain('>Today</a>');
	expect((await friend.go('/calendar')).html).not.toContain('>Today</a>');
});

it('keeps to two years, and takes no nonsense', async () => {
	for (const q of ['?month=1999-1', '?month=abc', '?month=2027-13', '?month=9999-12', '?month=']) expect((await owner.go(`/calendar${q}`)).status).toBe(200);
	const end = (await owner.go('/calendar?month=9999-1')).html;
	expect(wordsOf(end)).toContain(`${name(24)} ${now.getFullYear() + 2}`);
	expect(end).not.toContain('class="next');
	expect(await fetch(`${app.url}/calendar`, { redirect: 'manual' }).then((r) => r.status)).toBe(303);
});

it('asks Sonarr once for everybody, and keeps the rest when it is away', async () => {
	await owner.go(at(1));
	control.calendar = [];
	await Promise.all([owner.go(at(1)), owner.go(at(1))]);
	expect((await owner.go(at(1))).html).toContain('Kitchen Rivals');
	control.down.sonarr = true;
	const { html, status } = await owner.go(at(2));
	expect(status).toBe(200);
	expect(wordsOf(html)).toContain('Something may be missing here');
	expect(wordsOf((await owner.go(at(1))).html)).not.toContain('Something may be missing here');
});

it.skipIf(!CHROME).for([1440, 390])('goes from month to month and back to today, %i wide', { timeout: 30_000 }, async (width) => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.context().addCookies([...owner.cookies].map(([name, value]) => ({ name, value, url: app.url })));
		await page.goto(app.url);
		await page.waitForLoadState('networkidle');
		const title = page.getByRole('heading', { level: 1 });
		const link = page.locator('a[href="/calendar"]');
		// Nothing comes this week, so Home has no row.
		if (await link.count()) await link.click();
		else await page.goto(`${app.url}/calendar`);
		await expect.poll(() => title.innerText()).toContain(name(0));
		await page.waitForLoadState('networkidle');
		await page.locator('.next').click();
		await expect.poll(() => title.innerText()).toContain(name(1));
		// It begins with the first day that has something.
		const day = page.locator('section.day');
		expect(await day.innerText()).toMatch(/Kitchen Rivals[^]*Maple Street|Maple Street[^]*Kitchen Rivals/);
		await page.getByRole('button', { name: new RegExp(`${name(1)} 20, 1 new$`) }).click();
		expect(await day.innerText()).toContain('S2 E7');
		await page.getByRole('button', { name: 'Movies', exact: true }).click();
		expect(await day.innerText()).toContain('Nothing new');
		await page.getByRole('button', { name: 'TV shows', exact: true }).click();
		await day.getByRole('button', { name: /Little Foxes/ }).click();
		await page.getByRole('dialog', { name: 'Little Foxes' }).getByRole('link', { name: 'Go to the show' }).click();
		await page.waitForURL(/\/title\//);
		await expect.poll(() => title.innerText()).toContain('Little Foxes');
		await page.waitForTimeout(300);
		// The same month and day are there again.
		await page.goBack();
		await expect.poll(() => title.innerText()).toContain(name(1));
		await expect.poll(() => day.innerText()).toContain('S2 E7');
		await page.getByRole('link', { name: 'Today' }).click();
		await expect.poll(() => title.innerText()).toContain(name(0));
		expect(await day.innerText()).toContain('Today');
		expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
		expect(errors).toEqual([]);
	} finally { await browser.close(); }
});
