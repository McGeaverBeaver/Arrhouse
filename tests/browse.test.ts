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

/** What was asked for the cards of genres, by the first looks at Home. */
let pictures: string[] = [];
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
	pictures = world.browsed.filter((b) => b.includes('genreslider'));
}, 60_000);
beforeEach(() => void (world.browsed = []));
afterAll(async () => {
	Object.assign(world, { titles: [], library: {}, asked: [], browsed: [] });
	plays.history = usual;
	await app?.stop();
	s?.close();
});

it('shows genres at the end until somebody turns them off, also with an order from before', () => {
	expect(turnedOff('')).toEqual([]);
	expect(turnedOff('week,-tv,movies')).toEqual(['tv']);
	expect(turnedOff('week,-genres')).toEqual(['genres']);
	expect(turnedOff('genres,week')).toEqual([]);
	expect(arrange('week').at(-1)).toBe('genres');
});

it('shows the genres on Home unless they are turned off, and asks for them once', async () => {
	await boss.post('/settings/home?/order', { order: '-genres,movies,popular', for: 'everyone' });
	expect(shows((await friend.go('/')).html, 'Genres')).toBe(false);
	expect(world.browsed.filter((b) => b.includes('genreslider'))).toEqual([]);
	await boss.post('/settings/home?/order', { order: 'genres,movies,popular', for: 'everyone' });
	for (let i = 0; i < 3; i++) expect((await friend.go('/')).html).toContain('>Genres<');
	const { html } = await friend.go('/');
	// Two genres never have the same picture.
	expect(html).toContain('/img/new/wide/one.jpg');
	expect(html).toContain('/img/new/wide/two.jpg');
	// Signing in showed Home already, and that was the only time.
	expect(world.browsed.filter((b) => b.includes('genreslider'))).toEqual([]);
	expect(pictures.sort()).toEqual(['/discover/genreslider/movie', '/discover/genreslider/tv']);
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
	expect(shows(html, 'Custom search')).toBe(true);
	await friend.go('/browse/popular?kind=tv&state=0&state=3&country=US&service=8&age=PG&studio=420-Tidewater&to=2020-01-31');
	// Ages and studios are for movies, so they are not even sent.
	expect(query('tv')).toEqual({ sortBy: 'popularity.desc', firstAirDateLte: '2020-01-31', watchProviders: '8', watchRegion: 'US', language: 'en', status: '0|2|3' });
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
	expect(visible(asked.html)).toContain('aria-label="Waiting for approval"');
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
	expect(words).toContain('Custom search');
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

it('keeps saved filters for the person who saved them', async () => {
	const save = (who: Visitor, fields: Record<string, string>, what = 'save') => who.post(`/browse/popular?/${what}`, fields);
	const own = async (who: Visitor, at = 'popular') => [...visible((await who.go(`/browse/${at}`)).html).matchAll(/href="\?([^"]*)&amp;fav=(\d+)"[^>]*>([^<]*)</g)].map((m) => [m[3], m[1].replaceAll('&amp;', '&'), m[2]]);
	expect((await friend.go('/browse/popular')).html).not.toContain('Save favorite');
	expect((await friend.go('/browse/popular?genre=28')).html).toContain('Save favorite');
	expect((await save(friend, { name: 'Nothing', query: 'kind=movie&page=3&q=x' })).status).toBe(400);
	expect((await save(friend, { name: ' ', query: 'genre=28' })).status).toBe(400);
	expect((await save(friend, { name: 'Friday', query: 'genre=28&sort=new&genre=18&page=4&length=0-120&junk=1' })).status).toBe(200);
	const [[name, query, id]] = await own(friend);
	expect([name, query]).toEqual(['Friday', 'kind=movie&genre=18&genre=28&sort=new&length=0-120']);
	// The same filters in another order are the same, and are already saved.
	expect((await friend.go('/browse/popular?sort=new&genre=28&genre=18&length=0-120')).html).not.toContain('Save favorite');
	expect((await friend.go(`/browse/popular?genre=28&fav=${id}`)).html).toContain('Save favorite');
	expect((await save(friend, { name: 'friday', query: 'genre=28' })).status).toBe(400);
	// Nobody else sees it, changes it or removes it, and the other pages have their own.
	expect(await own(boss)).toEqual([]);
	expect((await save(boss, { name: 'Mine now', query: 'genre=28', over: id })).status).toBe(400);
	expect((await save(boss, { name: 'Mine now', id }, 'rename')).status).toBe(400);
	await save(boss, { id }, 'remove');
	expect(await own(friend, 'new-movies')).toEqual([]);
	expect(await own(friend)).toEqual([[name, query, id]]);
	expect((await save(friend, { name: 'Saturday', query: 'kind=tv&state=0', over: id })).status).toBe(200);
	expect(await own(friend)).toEqual([['Saturday', 'kind=tv&state=0', id]]);
	expect((await save(friend, { name: 'Sunday', id }, 'rename')).status).toBe(200);
	expect((await save(friend, { id }, 'remove')).status).toBe(200);
	expect(await own(friend)).toEqual([]);
});

it.skipIf(!CHROME)('reacts to a press on the words of a choice and on the line of a slider, and saves favorites', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, serviceWorkers: 'block' });
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		const popup = page.locator('dialog[open]');
		const has = (search: string) => expect.poll(() => decodeURIComponent(new URL(page.url()).search).replace(/&fav=\d+/, ''), { timeout: 5000 }).toBe(search);
		await page.goto(`${app.url}/browse/popular`);
		await page.waitForTimeout(500);
		/** A slow press, as people do it: the menu may not close before the button comes up. */
		const press = async (x: number, y: number) => {
			await page.mouse.move(x, y);
			await page.mouse.down();
			await page.waitForTimeout(120);
			await page.mouse.up();
		};
		const words = async (menu: string, choice: string) => {
			await page.getByRole('button', { name: menu }).click();
			await page.waitForTimeout(100);
			const row = (await page.locator('.menu label').filter({ hasText: choice }).boundingBox())!;
			await press(row.x + row.width - 8, row.y + row.height / 2);
		};
		await words('Order:', 'Newest first');
		await has('?kind=movie&sort=new');
		await words('Genre:', 'Action');
		await has('?kind=movie&genre=28&sort=new');
		await page.keyboard.press('Escape');

		await page.getByRole('button', { name: 'More filters' }).click();
		await popup.getByLabel('Score, from').scrollIntoViewIfNeeded();
		const line = (await popup.getByRole('group', { name: 'Score' }).locator('.line').boundingBox())!;
		const at = (part: number) => line.x + 13 + (line.width - 26) * part;
		await press(at(0.2), line.y + 22);
		await press(at(0.7), line.y + 22);
		expect(await popup.getByLabel('Score, from').inputValue()).toBe('2');
		expect(await popup.getByLabel('Score, to').inputValue()).toBe('7');
		// It can be dragged on from where it was pressed.
		await page.mouse.move(at(0.3), line.y + 22);
		await page.mouse.down();
		await page.mouse.move(at(0.4), line.y + 22, { steps: 4 });
		await page.mouse.up();
		await popup.getByRole('button', { name: 'Show titles' }).click();
		await has('?kind=movie&genre=28&sort=new&score=4-7');

		await page.getByRole('button', { name: 'Save favorite' }).click();
		await popup.getByLabel('Name').fill('Friday');
		await popup.getByRole('button', { name: 'Save', exact: true }).click();
		await page.getByRole('button', { name: 'Favorites: Friday' }).waitFor();
		expect(await page.getByRole('button', { name: 'Save favorite' }).count()).toBe(0);
		await has('?kind=movie&genre=28&sort=new&score=4-7');
		// Neither does a request in the preview take the filters away. Under the posters there are no buttons.
		expect(await page.locator('.grid button, .grid form').count()).toBe(0);
	await page.locator('.grid a').first().click();
	await page.locator('dialog[open]').getByRole('button', { name: /^Request/ }).first().click();
		await page.getByText('Waiting for approval').first().waitFor();
		await page.keyboard.press('Escape');
		await has('?kind=movie&genre=28&sort=new&score=4-7');
		await words('Order:', 'Oldest first');
		await has('?kind=movie&genre=28&sort=old&score=4-7');
		await page.getByRole('button', { name: 'Save favorite' }).click();
		await popup.getByRole('button', { name: 'Save as new' }).click();
		await popup.getByText('You already have one with that name.').waitFor();
		await popup.getByLabel('Name').fill('Old ones');
		await popup.getByRole('button', { name: 'Save as new' }).click();
		await page.getByRole('button', { name: 'Favorites: Old ones' }).click();
		await page.getByRole('link', { name: 'Friday' }).click();
		await has('?kind=movie&genre=28&sort=new&score=4-7');
		await words('Order:', 'By title');
		await page.getByRole('button', { name: 'Save favorite' }).click();
		await popup.getByRole('button', { name: 'Save changes' }).click();
		await page.getByRole('button', { name: 'Save favorite' }).waitFor({ state: 'detached' });
		await page.getByRole('button', { name: 'Favorites: Friday' }).click();
		await page.getByRole('button', { name: 'Edit Old ones' }).click();
		await popup.getByText('Remove', { exact: true }).click();
		await popup.getByRole('button', { name: 'Yes, remove it' }).click();
		await popup.waitFor({ state: 'detached' });
		await page.getByRole('button', { name: 'Favorites: Friday' }).click();
		expect(await page.getByRole('link', { name: 'Old ones' }).count()).toBe(0);
		await page.getByRole('link', { name: 'Friday' }).click();
		await has('?kind=movie&genre=28&sort=title&score=4-7');
	} finally {
		await browser.close();
	}
}, 45_000);

it('leaves out what is in the library, and keeps what was only asked for', async () => {
	const all = async (at: string) => titles((await friend.go(at)).html);
	// One is here, one is here but not shared with Dana, and one was asked for.
	const [here, hidden, asked] = [9101, 9301, 20_004];
	world.titles.unshift(...[here, hidden].map((id) => ({ ...worldTitle(id, 'movie', 'en'), genreIds: [28] })));
	const whole = (await friend.go('/browse/popular?kind=movie&score=1-9')).html;
	expect(shows(whole, 'The Long Tide')).toBe(true);
	expect(whole).toContain('Not shared with you');
	seerrState.media.push({ id: 302, tmdbId: asked, mediaType: 'movie', status: 3, seasons: [], downloadStatus: [] });
	const { html } = await friend.go('/browse/popular?kind=movie&where=not&score=1-9');
	const left = titles(html);
	expect(left).toHaveLength(40);
	expect(shows(html, 'The Long Tide')).toBe(false);
	expect(html).not.toContain('Not shared with you');
	expect(left).toContain(`movie-${asked}`);
	expect(html).toContain('found:-1');
	// It goes on until a page is full, and not through everything there is.
	expect(world.browsed.filter((b) => b.startsWith('/discover/movies?')).length).toBeLessThanOrEqual(6);
	const second = await all('/browse/popular?kind=movie&where=not&score=1-9&page=2');
	expect(second.filter((t) => left.includes(t))).toEqual([]);
	world.titles.splice(0, 2);
	expect(shows(html, 'Custom search')).toBe(true);
	// Our own lists have nothing else.
	expect((await friend.go('/browse/new-movies?where=not')).html).not.toContain('where:"not"');
});

it('keeps a favorite on for the other tab, and says what doesn’t come along', async () => {
	const save = (name: string, query: string) => friend.post('/browse/popular?/save', { name, query });
	await save('Plain English', 'kind=movie&language=en&sort=new');
	await save('For children', 'kind=movie&language=en&age=PG');
	const { html } = await friend.go('/browse/popular');
	const id = (name: string) => Number(html.match(new RegExp(`fav=(\\d+)"[^>]*>${name}<`))![1]);
	const tab = async (at: string, name: string) => {
		const page = (await friend.go(at)).html;
		return { page, to: page.match(new RegExp(`href="(\\?[^"]*)"[^>]*>${name}<`))![1].replaceAll('&amp;', '&') };
	};
	const plain = id('Plain English');
	const first = await tab(`/browse/popular?kind=movie&language=en&sort=new&fav=${plain}`, 'TV shows');
	expect(first.to).toBe(`?kind=tv&language=en&sort=new&fav=${plain}`);
	expect(shows(first.page, 'Plain English')).toBe(true);
	const other = await tab(`/browse/popular${first.to}`, 'Movies');
	expect(shows(other.page, 'Save favorite')).toBe(false);
	expect(visible(other.page)).toMatch(/<h1[^>]*>Plain English<\/h1>/);
	expect(other.to).toBe(`?kind=movie&language=en&sort=new&fav=${plain}`);
	// An age rating is for movies only, and is there again on the way back.
	const age = id('For children');
	const ages = await tab(`/browse/popular?kind=movie&language=en&age=PG&fav=${age}`, 'TV shows');
	expect(ages.to).toBe(`?kind=tv&language=en&fav=${age}`);
	const without = await tab(`/browse/popular${ages.to}`, 'Movies');
	expect(shows(without.page, 'The age rating in this filter is only for movies.')).toBe(true);
	expect(shows(without.page, 'Save favorite')).toBe(false);
	expect(without.to).toBe(`?kind=movie&language=en&age=PG&fav=${age}`);
	// A real change can be saved.
	expect(shows((await friend.go(`/browse/popular?kind=tv&language=en&sort=title&fav=${plain}`)).html, 'Save favorite')).toBe(true);
});
