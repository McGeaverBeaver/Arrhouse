import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { arrange, turnedOff } from '../src/lib/home.ts';
import { App, shows, Visitor, visible } from './app.ts';
import { control, KEYS, PEOPLE, plays, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** The pages behind the rows of Home, their filters, and the row with genres. */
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
/** The addresses of the titles in the grid. */
const titles = (html: string) => [...visible(html).matchAll(/href="\/title\/([\w-]+)" aria-haspopup/g)].map((m) => m[1]);
/** What the last look at a list was asked with. */
const query = (kind = 'movies') => {
	const { page, ...rest } = Object.fromEntries(new URL(world.browsed.findLast((b) => b.startsWith(`/discover/${kind}?`))!, 'http://x').searchParams);
	expect(Number(page)).toBeGreaterThan(0);
	return rest;
};

beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	world.titles = Array.from({ length: 300 }, (_, n) => ({ ...worldTitle(20_000 + n, n % 3 ? 'movie' : 'tv', 'en'), genreIds: [n % 2 ? 28 : 18] }));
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
	Object.assign(world, { titles: [], library: {}, asked: [], browsed: [] });
	plays.history = usual;
	await app?.stop();
	s?.close();
});

it('leaves genres off until somebody turns them on, also with an order from before', () => {
	expect(turnedOff('')).toEqual(['genres']);
	expect(turnedOff('week,-tv,movies')).toEqual(['tv', 'genres']);
	expect(turnedOff('genres,week')).toEqual([]);
	expect(arrange('week').at(-1)).toBe('genres');
});

it('shows the genres on Home once an admin turned them on, and asks for them once', async () => {
	expect(shows((await friend.go('/')).html, 'Movie genres')).toBe(false);
	expect(world.browsed.filter((b) => b.includes('genreslider'))).toEqual([]);
	await boss.post('/settings/home?/order', { order: 'genres,movies,popular', for: 'everyone' });
	for (let i = 0; i < 3; i++) expect((await friend.go('/')).html).toContain('Movie genres');
	const { html } = await friend.go('/');
	// Two genres never have the same picture.
	expect(html).toContain('/img/new/wide/one.jpg');
	expect(html).toContain('/img/new/wide/two.jpg');
	expect(world.browsed.filter((b) => b.includes('genreslider'))).toHaveLength(1);
	expect((await friend.go('/img/new/wide/one.jpg')).status).toBe(200);
});

it('starts with the row and goes on with what Seerr finds, without showing anything twice', async () => {
	const seen: string[] = [];
	for (let n = 1; n <= 5; n++) {
		const { html } = await friend.go(`/browse/popular?page=${n}`);
		// Much of the row is in what Seerr finds too, and still every page is full.
		expect(titles(html), `page ${n}`).toHaveLength(40);
		expect(html).toContain('found:200,pages:5');
		seen.push(...titles(html));
	}
	expect(new Set(seen).size).toBe(seen.length);
	// Past the end is the last page, and not a dead end.
	expect(titles((await friend.go('/browse/popular?page=500')).html)).toEqual(seen.slice(-40));
	expect(seen.sort()).toEqual(world.titles.filter((t) => t.mediaType === 'movie').map((t) => `movie-${t.id}`).sort());
	expect(titles((await friend.go('/browse/popular?kind=tv')).html).every((t) => t.startsWith('tv-'))).toBe(true);
});

it('passes every filter on', async () => {
	const { html } = await friend.go('/browse/popular?kind=movie&genre=28&genre=18&year=1990s&from=1994-05-01&service=8&service=9&studio=420-Tidewater&with=77-lighthouse&without=78-x&language=fr&age=PG&age=R&length=90-300&score=0-7&votes=100-1000&sort=title');
	expect(query()).toEqual({
		sortBy: 'original_title.asc', genre: '28|18', primaryReleaseDateGte: '1994-05-01', primaryReleaseDateLte: '1999-12-31', watchProviders: '8|9', watchRegion: 'CA', studio: '420', keywords: '77', excludeKeywords: '78',
		language: 'fr', certification: 'PG|R', certificationCountry: 'US', withRuntimeGte: '90', voteAverageLte: '7', voteCountGte: '100'
	});
	expect(shows(html, 'Popular right now')).toBe(true);
	await friend.go('/browse/popular?kind=tv&state=0&state=3&country=US&service=8&age=PG&studio=420-Tidewater&to=2020-01-31');
	// Ages and studios are for movies, so they are not even sent.
	expect(query('tv')).toEqual({ sortBy: 'popularity.desc', firstAirDateLte: '2020-01-31', watchProviders: '8', watchRegion: 'US', language: 'en', status: '0|3' });
});

it('is about a genre when that is what was pressed', async () => {
	expect(shows((await friend.go('/browse/popular?kind=movie&genre=28')).html, 'Action movies')).toBe(true);
	expect(shows((await friend.go('/browse/popular?kind=movie&genre=10770')).html, 'TV Movies')).toBe(true);
	expect(shows((await friend.go('/browse/popular?kind=tv&genre=10759')).html, 'Action & Adventure shows')).toBe(false);
	expect((await friend.go('/browse/popular?kind=tv&genre=10759')).html).toContain('Action &amp; Adventure shows');
});

it('takes nothing odd from the address', async () => {
	const { status } = await friend.go('/browse/popular?genre=x%7C1&year=99&service=-1&country=zz&studio=drop&with=1&language=../x&age=X&length=9-1&score=5-99&votes=50-1000&sort=constructor&page=-4&from=2020-99-99');
	expect(status).toBe(200);
	const q = query();
	expect(Object.keys(q).sort()).toEqual(['language', 'sortBy', 'voteCountGte']);
	for (const at of ['/browse/nothing', '/browse/constructor', '/browse/genres']) expect((await friend.go(at)).status).toBe(404);
});

it('shows only what is shared, on every page', async () => {
	const own = titles((await boss.go('/browse/new-movies')).html);
	const theirs = titles((await friend.go('/browse/new-movies')).html);
	expect(theirs.length).toBeGreaterThan(5);
	expect(theirs.length).toBeLessThan(own.length);
	for (const row of ['new-movies', 'new-episodes', 'popular-here', 'for-you']) {
		const { status, html } = await friend.go(`/browse/${row}`);
		expect(status, row).toBe(200);
		expect(shows(html, 'Private Home Video'), row).toBe(false);
	}
	expect(shows((await friend.go('/browse/new-movies?q=private')).html, 'No movies match.')).toBe(true);
});

it('filters our own lists here, and offers nothing there that does nothing', async () => {
	const all = titles((await boss.go('/browse/new-movies')).html);
	world.browsed = [];
	const { html } = await boss.go('/browse/new-movies?genre=Drama');
	expect(titles(html)).toEqual(all);
	expect(titles((await boss.go('/browse/new-movies?genre=Western')).html)).toEqual([]);
	expect(shows(html, 'More filters')).toBe(false);
	expect(shows(html, 'Streaming on')).toBe(false);
	expect(world.browsed).toEqual([]);
	const byName = [...(await boss.go('/browse/new-movies?sort=title')).html.matchAll(/<h3[^>]*>([^<]+)</g)].map((m) => m[1]);
	expect(byName).toEqual(byName.toSorted((a, b) => a.localeCompare(b)));
});

it('finds a title that is not in the list, and it can be requested there', async () => {
	const { html } = await friend.go('/browse/new-movies?q=hard');
	expect(html).toContain('Hard Water');
	expect(titles((await friend.go('/browse/popular?q=hard')).html)).toContain('movie-503');
	expect(shows((await friend.go('/browse/popular?q=hard')).html, 'More filters')).toBe(false);
	const asked = await friend.post('/browse/popular?/request&q=hard', { title: 'movie-503' });
	expect(shows(asked.html, 'Waiting for approval')).toBe(true);
});

it('says what there is to choose from, the best known services first', async () => {
	const got = JSON.parse((await friend.go('/browse/choices?kind=movie')).html);
	expect(got).toMatchObject({ country: 'CA', services: [{ id: 8, logo: '/img/new/service/first.jpg' }, { id: 9 }], languages: [{ value: 'en' }, { value: 'fr' }] });
	expect(JSON.parse((await friend.go('/browse/choices?kind=tv&country=US')).html).country).toBe('US');
	expect(JSON.parse((await friend.go('/browse/find?what=keyword&q=light')).html)).toEqual([{ id: 77, name: 'lighthouse' }]);
	expect(JSON.parse((await friend.go('/browse/find?what=studio&q=tide')).html)).toEqual([{ id: 420, name: 'Tidewater Films' }]);
	expect((await fetch(`${app.url}/browse/choices`, { redirect: 'manual' })).status).toBe(303);
});

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!CHROME)('counts what is chosen in a popup once it closes, and clears it again', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 400, height: 860 }, serviceWorkers: 'block' });
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		const popup = page.locator('dialog[open]');
		const has = (search: string) => expect.poll(() => decodeURIComponent(new URL(page.url()).search), { timeout: 5000 }).toBe(search);
		await page.goto(`${app.url}/browse/popular`);
		await page.waitForTimeout(500);
		await page.getByRole('button', { name: 'Filters', exact: true }).click();
		await page.getByRole('button', { name: 'Streaming on' }).click();
		await popup.getByRole('button', { name: 'Second Stream' }).click();
		expect(await popup.getByText('JustWatch').count()).toBe(1);
		await has('');
		await popup.getByRole('button', { name: 'Show titles' }).click();
		await has('?kind=movie&service=9');
		await page.getByRole('button', { name: 'More filters' }).click();
		await popup.getByText('PG-13').click();
		await popup.getByLabel('Score, from').focus();
		for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
		await popup.getByLabel('Studio').fill('tide');
		await popup.getByRole('button', { name: 'Tidewater Films' }).click();
		await page.keyboard.press('Escape');
		await has('?kind=movie&service=9&age=PG-13&score=6-10&studio=420-Tidewater+Films');
		await page.getByRole('button', { name: 'More filters (3)' }).click();
		await popup.getByRole('button', { name: 'Clear' }).click();
		await has('?kind=movie&service=9');
		await page.getByRole('button', { name: 'More filters' }).click();
		expect(await popup.getByText('Tidewater Films').count()).toBe(0);
		expect(await popup.getByLabel('Score, from').inputValue()).toBe('0');
	} finally {
		await browser.close();
	}
}, 30_000);

/** 1.0.61: what Seerr finds begins with the same titles as the row from Home, and those are taken out after the page was cut. */
it('has titles on every page, and a way on from each', async () => {
	const per: number[] = [];
	for (let n = 1, pages = 1; n <= pages; n++) {
		const { html } = await friend.go(`/browse/popular?page=${n}`);
		pages = Number(html.match(/found:\d+,pages:(\d+)/)![1]);
		per.push(titles(html).length);
		expect.soft(visible(html), `page ${n}`).toContain('aria-label="Pages"');
	}
	expect(per.filter((n) => n === 0), `titles on each page: ${per.join(' ')}`).toEqual([]);
});

it.skipIf(!CHROME)('survives the same keyword twice in the address', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	const context = await browser.newContext({ serviceWorkers: 'block' });
	await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const page = await context.newPage();
	await page.goto(`${app.url}/browse/popular?with=1-a&with=1-b`);
	await page.waitForTimeout(1500);
	const words = await page.locator('body').innerText();
	await browser.close();
	expect(words).toContain('Popular right now');
}, 30_000);

it('says so when Seerr is down', async () => {
	control.down.seerr = true;
	const { status, html } = await friend.go('/browse/popular?genre=18&year=2001');
	expect(status).toBe(200);
	expect(html).toContain('We can’t look that up right now');
	expect((await friend.go('/browse/new-movies')).status).toBe(200);
	control.down.seerr = false;
	expect(titles((await friend.go('/browse/popular?genre=18&year=2001')).html).length).toBeGreaterThan(0);
});
