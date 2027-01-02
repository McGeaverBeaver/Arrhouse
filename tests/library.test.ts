import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { NewTitles } from '../src/lib/types.js';
import { App, Visitor } from './app.ts';
import { arrShelf, GB, movie, show } from './arr-shelf.ts';
import { control, KEYS, PEOPLE, startStandIns, type Persona } from './stand-ins.ts';

/** The Library: who gets in, finding things among thousands of titles, and changing many at once. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const see = it.skipIf(!CHROME);
const SECOND: Persona = { sub: 'u-second', name: 'Robin Second', email: 'robin@example.com', groups: ['arrhouse-admins'] };
const MANY = 4000;

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let browser: Browser | undefined;
let [owner, friend, second]: Visitor[] = [];
let movies: Awaited<ReturnType<typeof arrShelf>>;
let shows: Awaited<ReturnType<typeof arrShelf>>;

const as = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/');
	return v;
};
const titles = (html: string) => [...html.matchAll(/<strong[^>]*>([^<]+)<\/strong> <span class="soft/g)].map((m) => m[1]);
const list = async (query: string) => titles((await owner.go(`/library?${query}`)).html);
const change = (v: Visitor, body: { kind: 'movie' | 'tv'; ids: unknown[]; [key: string]: unknown }) => v.go('/library/change', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ titles: (body.ids as number[]).map((id) => NAMES[body.kind](id)), ...body }) });
/** Until every task has ended. */
const settled = () => expect.poll(async () => (await owner.go('/tasks')).html).not.toMatch(/"state":"(waiting|running)"/);
const NAMES = { movie: (id: number) => ['', 'The Long Tide'][id] ?? `Reel ${String(id - 100).padStart(4, '0')}`, tv: (id: number) => (id === 12 ? 'Kitchen Rivals' : 'Little Foxes') };
const give = (id: string, on: boolean, more: Record<string, string> = {}) => owner.post('/manage/people', { id, giving: '1', givingLibrary: '1', ...(on && { library: 'on' }), ...more });
const open = async (who: Visitor, path: string, viewport = { width: 1280, height: 800 }): Promise<Page> => {
	const context = await browser!.newContext({ viewport, serviceWorkers: 'block' });
	await context.addCookies([...who.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const page = await context.newPage();
	page.setDefaultTimeout(20_000);
	await page.goto(app.url + path);
	await page.waitForLoadState('networkidle');
	return page;
};

beforeAll(async () => {
	services = await startStandIns();
	movies = await arrShelf('movie', KEYS.radarr, [
		movie(1, 'The Long Tide', { genres: ['Drama', 'Mystery'], year: 2025, sizeOnDisk: 20 * GB }), movie(2, 'Harbour Lights', { hasFile: false, sizeOnDisk: 0, movieFile: undefined }),
		movie(3, 'Copper Canyon', { hasFile: false, isAvailable: false, sizeOnDisk: 0 }), movie(4, 'Saltwater Road', { monitored: false, qualityProfileId: 6 }),
		...Array.from({ length: MANY }, (_, i) => movie(100 + i, `Reel ${String(i).padStart(4, '0')}`, { year: 1980 + (i % 40), genres: ['Archive'] }))
	], [{ title: 'Paper Moons', year: 2025, tmdbId: 777, overview: 'Two sisters fold a sky.', images: [], remotePoster: 'https://image.tmdb.org/t/p/original/moons.jpg' }, { title: 'Paper Tide', year: 2025, tmdbId: 10_001, images: [] }, { title: 'Copper Cannon', year: 2025, tmdbId: 778, images: [] }, { title: 'Paper Tide 2', year: 2025, tmdbId: 779, images: [] }]);
	shows = await arrShelf('tv', KEYS.sonarr, [show(12, 'Kitchen Rivals', 12, 14), show(13, 'Little Foxes', 8, 8)], [
		{ title: 'Ferry Lane', year: 2026, tvdbId: 555, images: [{ coverType: 'poster', remoteUrl: 'https://artworks.thetvdb.com/banners/posters/555-1.jpg' }] },
		{ title: 'Ferry Trick', year: 2026, tvdbId: 556, images: [{ coverType: 'poster', remoteUrl: 'https://artworks.thetvdb.com.evil.example/banners/x.jpg' }] }
	]);
	app = await new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr, OWNER: PEOPLE.admin.email }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const [id, url] of Object.entries({ plex: services.plex, seerr: services.seerr, radarr: movies.url, sonarr: shows.url })) expect((await local.post('/manage?/save', { id, url, key: KEYS[id as 'plex'] })).html).toContain('Saved. Connected');
	[owner, friend, second] = [await as(PEOPLE.admin), await as(PEOPLE.friend), await as(SECOND)];
	if (CHROME) browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
}, 60_000);
afterAll(async () => {
	await browser?.close();
	await app.stop();
	services.close();
	movies.close();
	shows.close();
});
beforeEach(() => {
	movies.asked.length = shows.asked.length = 0;
	movies.refuse = '';
});

it('is for the owner, for admins, and for whoever the owner gives it to', async () => {
	const PLACES = ['/library', '/library/add', '/library/new?q=paper', '/library/ids', '/img/library/movie/1', '/img/tvdb/banners/a.jpg', '/manage/title/radarr-1'];
	const link = 'href="/library"';
	for (const p of PLACES) expect((await friend.go(p)).status, p).toBe(403);
	expect((await change(friend, { kind: 'movie', ids: [1], do: 'search' })).status).toBe(403);
	expect((await friend.post('/library?/add', { kind: 'movie', id: '777' })).status).toBe(403);
	expect(movies.asked).toEqual([]);
	expect((await friend.go('/')).html).not.toContain(link);
	for (const v of [owner, second]) expect((await v.go('/library')).status).toBe(200);

	// To someone who isn't an admin: the Library, and nothing else.
	expect((await give('u-friend', true)).status).toBe(200);
	const home = (await friend.go('/')).html;
	expect(home).toContain(link);
	expect(home).not.toMatch(/href="\/(activity|requests)"/);
	expect((await friend.go('/library')).html).toContain('The Long Tide');
	expect((await friend.go('/manage/title/radarr-1')).html).toContain('The Long Tide');
	for (const p of ['/activity', '/manage/people', '/manage', '/manage/streams', '/manage/changes']) expect((await friend.go(p)).status, p).toBe(403);
	expect((await friend.go('/manage/title/radarr-1?get=watched')).html).toBe('{"watched":""}');

	// Away from an admin, and a form that doesn't know about it changes nothing.
	await give('u-second', false);
	await owner.post('/manage/people', { id: 'u-second', giving: '1' });
	expect((await second.go('/library')).status).toBe(403);
	expect((await second.go('/')).html).not.toContain(link);
	expect((await second.go('/activity')).status).toBe(200);
	// Nobody else can give it.
	expect((await friend.post('/manage/people', { id: 'u-second', giving: '1', givingLibrary: '1', library: 'on' })).status).toBe(403);
	await give('u-second', true);
	expect((await second.go('/library')).status).toBe(200);
	const log = (await owner.go('/manage/changes')).html;
	expect(log).toContain('Made Dana Friend a library manager');
	expect(log).toContain('Robin Second is no longer a library manager');
	await give('u-friend', false);
	expect((await friend.go('/library')).status).toBe(403);
});

it('finds, filters and sorts among thousands of titles', async () => {
	expect(await list('q=long tid')).toEqual(['The Long Tide']);
	expect(await list('q=harbor ligths')).toEqual(['Harbour Lights']);
	expect((await owner.go('/library?q=harbor ligths')).html).toContain('Did you mean one of these?');
	expect(await list('q=zzzz')).toEqual([]);
	expect(await list('show=missing')).toEqual(['Harbour Lights']);
	expect(await list('show=off')).toEqual(['Saltwater Road']);
	expect(await list('quality=6')).toEqual(['Saltwater Road']);
	expect(await list('genre=Mystery')).toEqual(['The Long Tide']);
	expect(await list('year=2025')).toEqual(['The Long Tide']);
	// Several of one kind are any of them, and different kinds narrow each other. Missing goes together with either of the other two.
	expect(await list('genre=Mystery&genre=Drama')).toEqual(await list('genre=Drama'));
	expect(await list('year=2025&genre=Mystery&genre=Archive')).toEqual(['The Long Tide']);
	expect(await list('quality=6&quality=4&show=off')).toEqual(['Saltwater Road']);
	expect(await list('show=missing&show=off')).toEqual([]);
	expect(await list('show=missing&show=monitored')).toEqual(['Harbour Lights']);
	expect(await list('show=missing&show=monitored&show=off')).toEqual(['Harbour Lights']);
	expect(await list('show=monitored&show=off')).toEqual(await list(''));
	expect((await list('sort=size'))[0]).toBe('The Long Tide');
	// Without a file they are last in both directions.
	const pages = Math.ceil((MANY + 4) / 60);
	for (const sort of ['size', 'small']) expect((await list(`sort=${sort}&page=${pages}`)).slice(-2), sort).toEqual(['Copper Canyon', 'Harbour Lights']);
	expect((await list('sort=small'))[0]).not.toBe('The Long Tide');
	expect((await list('sort=added'))[0]).toBe(`Reel ${MANY - 1}`);
	expect((await list(''))[0]).toBe('Copper Canyon');
	expect(await list('page=2')).toHaveLength(60);
	expect((await list('page=99999')).length).toBeGreaterThan(0);
	expect(await list('kind=tv')).toEqual(['Kitchen Rivals', 'Little Foxes']);
	expect((await owner.go('/library?kind=tv')).html).toContain('12 of 14 episodes');
	const { html } = await owner.go('/library?show=nonsense&quality=x&sort=constructor&kind=__proto__');
	expect(titles(html)[0]).toBe('Copper Canyon');
	expect(html).toContain('Not out yet');
	// All of that comes from here, not from Radarr.
	const before = movies.reads;
	const started = Date.now();
	for (let i = 0; i < 10; i++) await owner.go(`/library?q=rel ${i}`);
	expect(Date.now() - started).toBeLessThan(3000);
	expect(movies.reads).toBe(before);
});

it('changes many at once, and checks each call itself', async () => {
	const { ids } = JSON.parse((await owner.go('/library/ids?genre=Archive')).html) as { ids: [number, { title: string; size: number }][] };
	expect(ids).toHaveLength(MANY);
	const some = ids.slice(0, 3).map(([id]) => id);
	const ok = async (body: object) => {
		expect((await change(owner, { kind: 'movie', ids: some, ...body })).html).toMatch(/^\{"task":\d+\}$/);
		await settled();
	};
	await ok({ do: 'set', set: { monitored: false } });
	expect(await list('show=off')).toEqual(['Reel 0000', 'Reel 0001', 'Reel 0002', 'Saltwater Road']);
	await ok({ do: 'set', set: { profile: 6 } });
	await ok({ do: 'search' });
	await ok({ do: 'rename' });
	await ok({ do: 'rescan' });
	await ok({ do: 'remove', files: false });
	expect(movies.asked.map((a) => a.what)).toEqual(['PUT /movie/editor', 'PUT /movie/editor', 'POST /command MoviesSearch', 'POST /command RenameMovie', 'POST /command RefreshMovie', 'DELETE /movie/editor']);
	for (const a of movies.asked) expect(a.body.movieIds).toEqual(some);
	expect(movies.asked.at(-1)!.body).toMatchObject({ deleteFiles: false, addImportExclusion: false });
	expect(await list('q=reel 0001')).toEqual([]);
	// Numbers from the other kind are refused, so nothing is done to titles nobody chose.
	expect((await change(owner, { kind: 'tv', ids: [12, 13], titles: ['The Long Tide', 'Harbour Lights'], do: 'remove', files: true })).status).toBe(400);
	expect((await change(owner, { kind: 'tv', ids: [12, 13], titles: undefined, do: 'remove', files: true })).status).toBe(400);
	expect(shows.asked).toEqual([]);
	await change(owner, { kind: 'tv', ids: [12, 13], do: 'search' });
	await settled();
	expect(shows.asked.map((a) => a.body)).toEqual([{ name: 'SeriesSearch', seriesId: 12 }, { name: 'SeriesSearch', seriesId: 13 }]);
	const log = (await owner.go('/manage/changes')).html;
	expect(log).toContain('Took 3 movies: Reel 0000, Reel 0001, Reel 0002 out of Radarr and kept their files');

	// Nothing is done with a list that isn't right.
	movies.asked.length = 0;
	const rest = ids.slice(3).map(([id]) => id);
	for (const bad of [
		{ ids: some, do: 'search' }, { ids: [], do: 'search' }, { ids: [1, 1], do: 'search' }, { ids: ['1'], do: 'search' }, { ids: [1], do: 'explode' }, { ids: [1], do: 'remove' }, { ids: [1], do: 'set', set: { profile: 99 } },
		{ ids: rest.slice(0, 101), do: 'search' }
	]) expect((await change(owner, { kind: 'movie', ...bad })).status, JSON.stringify(bad).slice(0, 60)).toBe(400);
	expect((await owner.go('/library/change', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ kind: 'movie', ids: [1], do: 'search' }) })).status).toBeGreaterThanOrEqual(400);
	expect(movies.asked).toEqual([]);
	movies.refuse = 'The disk is read only';
	await change(owner, { kind: 'movie', ids: [1], do: 'rename' });
	await expect.poll(async () => (await owner.go('/tasks')).html).toContain('0 of 1 done. The disk is read only');
});

it('adds a movie or a show', async () => {
	const more = async (query: string) => JSON.parse((await owner.go(`/library/new?${query}`)).html) as NewTitles;
	const first = await more('q=paper');
	expect(first.titles.find((t) => t.title === 'Paper Moons')).toMatchObject({ at: '', poster: '/img/new/poster/moons.jpg' });
	// It's there under another name. What the page shows already isn't said twice, unless a filter hides it.
	expect(first.titles.filter((t) => t.at)).toHaveLength(1);
	expect((await more('q=tide')).titles.filter((t) => t.at)).toEqual([]);
	expect((await more('q=tide&year=1901')).titles.filter((t) => t.at)).toHaveLength(1);
	expect((await more('other&q=tide')).titles.filter((t) => t.at)).toHaveLength(1);
	const tv = await more('kind=tv&q=ferry');
	expect(tv.titles.map((t) => t.poster)).toContain('/img/tvdb/banners/posters/555-1.jpg');
	expect(JSON.stringify(tv)).not.toContain('evil');
	expect((await more('q=p')).titles).toEqual([]);
	expect(JSON.parse((await owner.go('/library/new?folders&kind=tv')).html)).toEqual({ folders: [{ path: '/data/tv', free: expect.stringMatching(/ TB free$/) }], problem: '' });
	// The page for adding is gone, but its address still leads somewhere.
	expect((await owner.go('/library/add?kind=tv&q=ferry')).url).toContain('/library?kind=tv&q=ferry');

	const wish = { kind: 'movie', id: '777', profile: '6', folder: '/data/movie', search: 'on' };
	for (const bad of [{ folder: '/etc' }, { profile: '99' }, { id: '123456' }, { id: 'x' }, { kind: 'music' }]) expect((await owner.post('/library?/add', { ...wish, ...bad })).status).toBe(400);
	expect(movies.asked).toEqual([]);
	expect((await owner.post('/library?/add', wish)).html).toContain('Paper Moons was added. Radarr is looking for it.');
	expect(movies.asked[0].body).toMatchObject({ title: 'Paper Moons', tmdbId: 777, qualityProfileId: 6, rootFolderPath: '/data/movie', monitored: true, addOptions: { searchForMovie: true } });
	expect(await list('q=paper moons')).toEqual(['Paper Moons']);
	await owner.post('/library?/add', { kind: 'tv', id: '555', profile: '4', folder: '/data/tv', episodes: 'future' });
	expect(shows.asked[0].body).toMatchObject({ tvdbId: 555, seasonFolder: true, monitored: true, addOptions: { monitor: 'future', searchForMissingEpisodes: false } });
});

it('renames, rescans and shows the history of one title', async () => {
	const at = '/manage/title/radarr-1';
	const ask = async (body: object) => (await owner.go(at, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).html;
	expect((await owner.go(`${at}?get=renames`)).html).toContain('New Name (2024).mkv');
	expect((await owner.go(`${at}?get=past`)).html).toMatch(/Added to the library · Bluray-1080p.*Download started/);
	expect(await ask({ do: 'rename' })).toContain('is renaming the files of The Long Tide');
	expect(await ask({ do: 'rescan' })).toContain('looking at the disk again');
	expect(movies.asked.map((a) => a.body)).toEqual([{ name: 'RenameMovie', movieIds: [1] }, { name: 'RefreshMovie', movieIds: [1] }]);
	expect((await owner.go('/manage/title/radarr-99999')).html).toContain('isn’t in Radarr anymore');
	expect((await owner.go('/manage/title/plex-1')).status).toBe(400);
	// Someone else's download can't be touched by going through a title.
	await give('u-friend', true);
	const byHand = await friend.go(at, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'download', id: 'sonarr-1', what: 'import' }) });
	expect(byHand.status).toBe(400);
	const mine = await friend.go(at, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ do: 'download', id: 'sab-SABnzbd_nzo_1', what: 'remove' }) });
	expect(mine.html).toContain('That download isn’t there anymore');
	await give('u-friend', false);
});

it('keeps requests within reach, and tells admins that some wait', async () => {
	expect((await friend.go('/')).html).not.toMatch(/class="tab[^"]*" href="\/requests"/);
	expect((await friend.go('/settings')).html).toContain('href="/requests"');
	// It opens as a page of Settings, with the list next to it.
	const page = (await friend.go('/requests')).html;
	expect(page).toMatch(/<a href="\/requests"[^>]*aria-current="page"/);
	expect(page).toContain('href="/settings/home"');
	expect(page.match(/<main/g)).toHaveLength(1);
	const before = Number((await owner.go('/streams')).html.match(/"attention":(\d+)/)![1]);
	expect((await friend.post('/title/movie-501?/request', { title: 'movie-501' })).html).toContain('Waiting for approval');
	expect((await owner.go('/streams')).html).toContain(`"attention":${before + 1}`);
	expect((await owner.go('/activity')).html).toMatch(/requests? waits? for approval/);
});

see('selects, asks with the number, and goes through a long list in parts', async () => {
	const page = await open(owner, '/library?genre=Archive');
	const left = movies.titles.filter((t) => t.genres?.[0] === 'Archive').length;
	await page.getByRole('searchbox', { name: 'Find or add a title' }).fill('reel 00');
	await page.waitForURL(/q=reel/);
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	await page.getByRole('button', { name: /^Reel 0003/ }).click();
	await page.getByText('1 selected').waitFor();
	await page.getByRole('button', { name: /^Select all/ }).click();
	const many = movies.titles.filter((t) => t.title.startsWith('Reel 00')).length;
	await page.getByText(`${many} selected`).waitFor();
	await page.getByRole('button', { name: 'Change them' }).click();
	const popup = page.getByRole('dialog');
	await popup.getByRole('button', { name: /^Remove/ }).click();
	const go = popup.getByRole('button', { name: /^Take|^Delete \d/ });
	expect(await go.isDisabled()).toBe(true);
	await popup.getByRole('radio', { name: /^Delete the files too/ }).check();
	expect(await go.isDisabled()).toBe(true);
	expect(await go.innerText()).toBe(`Delete ${many} movies and their files`);
	await popup.getByRole('checkbox', { name: `Yes, delete ${many} movies, ${many * 8} GB` }).check();
	await go.click();
	await popup.getByText(`${many} movies and their files were deleted.`).waitFor();
	expect(movies.asked.map((a) => (a.body.movieIds as number[]).length)).toEqual([...Array(Math.floor(many / 10)).fill(10), ...(many % 10 ? [many % 10] : [])]);
	await popup.getByRole('button', { name: 'Done' }).click();
	await page.getByText('0 selected').waitFor();
	expect(movies.titles.filter((t) => t.genres?.[0] === 'Archive')).toHaveLength(left - many);
	await page.context().close();
}, 40_000);

see('selects everything up to the one that is pressed with Shift, in the order on the page', async () => {
	const page = await open(owner, '/library?genre=Archive');
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	const titles = page.locator('.grid .title');
	const selected = async () => (await titles.evaluateAll((all) => all.flatMap((x, i) => (x.getAttribute('aria-pressed') === 'true' ? [i] : [])))).join();
	await titles.nth(4).click();
	await titles.nth(1).click({ modifiers: ['Shift'] });
	expect(await selected()).toBe('1,2,3,4');
	// It goes on from the same one.
	await titles.nth(6).click({ modifiers: ['Shift'] });
	expect(await selected()).toBe('1,2,3,4,5,6');
	expect(await page.evaluate(() => String(getSelection()))).toBe('');
	// And takes away again after one was taken away.
	await titles.nth(2).click();
	await titles.nth(5).click({ modifiers: ['Shift'] });
	expect(await selected()).toBe('1,6');
	expect(page.context().pages()).toHaveLength(1);
	// From one page to the next.
	await page.getByRole('button', { name: 'Stop selecting' }).first().click();
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	const count = await titles.count();
	await titles.nth(count - 2).click();
	await page.getByRole('link', { name: 'Next' }).click();
	await page.waitForURL(/page=2/);
	await titles.nth(1).click({ modifiers: ['Shift'] });
	await page.getByText('4 selected').waitFor();
	expect(await selected()).toBe('0,1');
	await page.context().close();
}, 40_000);

see('filters with the keyboard, and drops what a filter hides from the selection', async () => {
	const page = await open(owner, '/library');
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	for (const name of [/^Harbour Lights/, /^Copper Canyon/]) await page.getByRole('button', { name }).click();
	await page.getByText('2 selected').waitFor();
	const show = page.getByRole('button', { name: /^Show/ });
	await show.focus();
	await page.keyboard.press('Enter');
	await page.locator('input[value=missing]:focus').waitFor();
	await page.keyboard.press('Space');
	await page.waitForURL(/show=missing/);
	await page.getByText('1 selected').waitFor();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Space');
	await page.waitForURL(/show=missing&show=monitored/);
	await page.keyboard.press('Escape');
	expect(await show.innerText()).toBe('Missing, monitored');
	expect(await show.evaluate((b) => b === document.activeElement)).toBe(true);
	expect(await page.getByRole('checkbox', { name: 'Missing' }).isVisible()).toBe(false);
	await page.getByRole('button', { name: /^Order/ }).click();
	await page.getByRole('radio', { name: 'Smallest files first' }).click();
	await page.waitForURL(/sort=small/);
	await page.getByRole('radio', { name: 'By title' }).waitFor({ state: 'hidden' });
	await page.getByRole('link', { name: 'Clear' }).click();
	await page.waitForURL(/library\?kind=movie$/);
	expect(await show.innerText()).toBe('Everything');
	await page.context().close();
}, 40_000);

see('drops a late answer to Select all, and keeps the button off while a filter loads', async () => {
	const page = await open(owner, '/library?kind=movie');
	const slow = async (what: RegExp) => page.route(what, async (r) => {
		await new Promise((done) => setTimeout(done, 1000));
		await r.continue().catch(() => {});
	});
	const change = page.getByRole('button', { name: /^Change (it|them)/ });
	const late = async (then: () => Promise<unknown>) => {
		const answer = page.waitForResponse((r) => r.url().includes('/library/ids'));
		await page.getByRole('button', { name: /^Select all/ }).click();
		await then();
		await answer;
		await page.waitForTimeout(300);
	};
	await page.getByRole('button', { name: 'Select', exact: true }).click();
	await slow(/library\/ids/);
	// A movie and a show can have the same number.
	await late(async () => {
		await page.getByRole('link', { name: 'TV shows' }).click();
		await page.waitForURL(/kind=tv/);
	});
	await page.getByText('0 selected').waitFor();
	await page.getByRole('link', { name: 'Movies', exact: true }).click();
	await page.waitForURL(/kind=movie/);
	await late(async () => {
		await page.getByRole('button', { name: 'Stop selecting' }).first().click();
		await page.getByRole('button', { name: 'Select', exact: true }).click();
	});
	await page.getByText('0 selected').waitFor();
	await late(async () => {
		await page.getByRole('button', { name: /^Show/ }).click();
		await page.getByRole('checkbox', { name: 'Missing' }).check();
		await page.waitForURL(/show=missing/);
		await page.keyboard.press('Escape');
	});
	await page.getByText('0 selected').waitFor();
	// Emptied while the check runs, and filtered again: it can still be used after that.
	await page.getByRole('button', { name: /^Harbour Lights/ }).click();
	await page.getByRole('button', { name: /^Show/ }).click();
	await page.getByRole('checkbox', { name: 'Monitored', exact: true }).check();
	await page.waitForURL(/show=monitored/);
	await page.keyboard.press('Escape');
	expect(await change.isDisabled()).toBe(true);
	await page.getByRole('button', { name: /^Harbour Lights/ }).click();
	await page.getByRole('link', { name: 'Clear' }).click();
	await page.waitForURL(/library\?kind=movie$/);
	await page.getByRole('button', { name: /^Harbour Lights/ }).click();
	await page.waitForTimeout(1300);
	expect(await change.isEnabled()).toBe(true);
	// While the page with the new filter is on its way, what is selected can still be something else.
	await slow(/__data\.json/);
	await page.getByRole('button', { name: /^Show/ }).click();
	await page.getByRole('checkbox', { name: 'Missing' }).check();
	await page.waitForTimeout(100);
	expect(await change.isDisabled()).toBe(true);
	await page.context().close();
}, 40_000);

see('has a search box as wide on a title as on Home, with and without someone watching', async () => {
	for (const width of [900, 1280, 1768, 2560]) {
		const page = await open(owner, '/', { width, height: 800 });
		const box = async () => (await page.locator('header .find > *').first().boundingBox())!;
		const home = await box();
		await page.goto(app.url + '/title/101');
		await page.waitForLoadState('networkidle');
		expect(await box(), String(width)).toEqual(home);
		await page.route('**/streams', (r) => r.fulfill({ json: { list: [], error: '', attention: 0 } }));
		await page.reload();
		await page.waitForLoadState('networkidle');
		expect((await box()).width, String(width)).toBe(home.width);
		await page.context().close();
	}
}, 40_000);

see('filters, opens a title and adds one, on a phone too', async () => {
	const page = await open(owner, '/library', { width: 390, height: 800 });
	expect(await page.getByRole('button', { name: /^Genre/ }).isVisible()).toBe(false);
	await page.getByRole('button', { name: 'Filters' }).click();
	const genre = page.getByRole('button', { name: /^Genre/ });
	await genre.click();
	await page.getByRole('checkbox', { name: 'Mystery' }).check();
	await page.waitForURL(/genre=Mystery/);
	await page.getByRole('checkbox', { name: 'Drama' }).check();
	await page.waitForURL(/genre=Mystery&genre=Drama|genre=Drama&genre=Mystery/);
	await page.getByRole('button', { name: 'Done' }).click();
	expect(await genre.innerText()).toBe('2 genres');
	await page.getByRole('button', { name: /^The Long Tide/ }).click();
	await page.getByRole('link', { name: 'Manage movie' }).click();
	await page.getByRole('button', { name: 'More for The Long Tide' }).click();
	await page.getByRole('menuitem', { name: 'Rename files' }).click();
	await page.getByText('New Name (2024).mkv').waitFor();
	await page.getByRole('button', { name: 'Rename the file' }).click();
	await page.getByText('is renaming').waitFor();

	// From the movies too, and what is typed while an answer is on its way stays.
	await page.goto(app.url + '/library?kind=movie');
	const box = page.getByRole('searchbox', { name: 'Find or add a title' });
	await page.route(/__data\.json/, async (r) => {
		await new Promise((done) => setTimeout(done, 600));
		await r.continue().catch(() => {});
	});
	await box.fill('ferry');
	await page.waitForTimeout(500);
	await box.pressSequentially(' tr');
	await page.waitForURL(/q=ferry\+tr/);
	await page.waitForTimeout(900);
	expect(await box.inputValue()).toBe('ferry tr');
	await page.getByRole('button', { name: 'Add Ferry Trick, 2026' }).click();
	await page.getByRole('button', { name: 'Add this show' }).click();
	await page.getByText('Ferry Trick was added').waitFor();
	expect(shows.titles.some((t) => t.title === 'Ferry Trick')).toBe(true);
	await page.getByText('In the library').first().waitFor();
	await page.context().close();
}, 40_000);

it('asks once for a name, and not for the folders', async () => {
	for (const s of [movies, shows]) Object.assign(s, { looked: [], folders: 0, lookup: 300 });
	await Promise.all(Array.from({ length: 6 }, () => owner.go('/library/new?q=Lane  One')));
	await owner.go('/library/new?q=lane one&year=2024');
	for (const q of ['??', '!!']) await owner.go(`/library/new?${new URLSearchParams({ q })}`);
	expect(movies.looked).toEqual(['lane  one', '??', '!!']);
	expect([movies.folders, shows.looked.length]).toEqual([0, 0]);
	movies.lookup = shows.lookup = 0;
});

see('shows what it has while the other app hangs, and says it when something was added', async () => {
	for (const s of [movies, shows]) Object.assign(s, { looked: [], folders: 0 });
	shows.lookup = 6000;
	const page = await open(owner, '/library?q=copper cannon');
	await page.getByText('Did you mean one of these?').waitFor();
	await page.getByRole('button', { name: 'Add Copper Cannon, 2025' }).waitFor();
	await page.getByText('Looking for shows…').waitFor();
	// The page looks again by itself. That asks nothing new.
	await page.clock.install();
	await page.reload();
	await page.getByRole('button', { name: 'Select', exact: true }).waitFor();
	for (let i = 0; i < 4; i++) {
		await page.clock.runFor(31_000);
		await new Promise((r) => setTimeout(r, 200));
	}
	expect([movies.looked, shows.looked, movies.folders, shows.folders]).toEqual([['copper cannon'], ['copper cannon'], 0, 0]);
	await page.getByRole('button', { name: 'Add Copper Cannon, 2025' }).click();
	await page.getByRole('button', { name: 'Add this movie' }).click();
	await page.getByText('Copper Cannon was added').waitFor();
	// Someone who types slowly is asked for one name, not for every letter.
	await page.clock.resume();
	movies.looked.length = 0;
	await page.getByRole('searchbox', { name: 'Find or add a title' }).press('End');
	await page.getByRole('searchbox', { name: 'Find or add a title' }).pressSequentially(' two', { delay: 750 });
	await expect.poll(() => movies.looked, { timeout: 5000 }).toEqual(['copper cannon two']);
	expect(movies.folders).toBeGreaterThan(0);
	expect(shows.folders).toBe(0);
	await page.context().close();
	shows.lookup = 0;
}, 40_000);

it('stays up when a show is added while Sonarr isn’t connected', async () => {
	await owner.post('/manage?/remove', { id: 'sonarr' });
	expect((await owner.post('/library?/add', { kind: 'tv', id: '556', profile: '4', folder: '/data/tv' })).status).toBe(400);
	expect((await owner.go('/library')).status).toBe(200);
	await owner.post('/manage?/save', { id: 'sonarr', url: shows.url, key: KEYS.sonarr });
});

see('says it when Radarr has no folder for a new title', async () => {
	movies.homeless = true;
	const page = await open(owner, '/library?q=paper tide');
	await page.getByRole('button', { name: 'Add Paper Tide 2, 2025' }).click();
	await page.getByText('Add a folder in Radarr first.').waitFor();
	expect(await page.getByRole('button', { name: 'Add this movie' }).isDisabled()).toBe(true);
	await page.context().close();
	movies.homeless = false;
});

see('can be a grid, a list or an overview, and remembers it on this device', async () => {
	for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
		const page = await open(owner, '/library?kind=movie&sort=size&show=files', viewport);
		const turn = (name: string) => page.getByRole('button', { name, exact: true }).click();
		const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
		expect(await page.locator('ul.grid').count()).toBe(1);
		await turn('List');
		const first = page.locator('ul.list button').first();
		await first.waitFor();
		// What was filtered and sorted stays, and so does the address.
		expect(new URL(page.url()).searchParams.get('sort')).toBe('size');
		expect(await first.innerText()).toMatch(/The Long Tide[^]*Bluray-1080p[^]*20 GB/);
		expect(await wide()).toBeLessThanOrEqual(0);
		await turn('Select');
		await first.click();
		await page.locator('ul.list button').nth(3).click({ modifiers: ['Shift'] });
		await page.getByText('4 selected').waitFor();
		await turn('Overview');
		await page.locator('ul.overview').waitFor();
		// Nothing that was selected is lost on the way.
		await page.getByText('4 selected').waitFor();
		expect(await wide()).toBeLessThanOrEqual(0);
		await page.goto(`${app.url}/library?kind=tv`);
		await page.waitForLoadState('networkidle');
		expect(await page.locator('ul.overview').innerText()).toMatch(/Kitchen Rivals[^]*12 of 14/);
		await page.locator('ul.overview button', { hasText: 'Kitchen Rivals' }).click();
		await page.locator('dialog[open]').getByRole('heading', { name: 'Kitchen Rivals' }).waitFor();
		await page.context().close();
	}
}, 60_000);

it('sends summaries only for the overview, and takes no other view', async () => {
	const v = new Visitor(app.url);
	for (const [k, c] of owner.cookies) v.cookies.set(k, c);
	expect((await v.go('/library?kind=movie')).html).toContain('class="grid');
	expect((await v.post('/library?/view', { view: 'constructor' })).status).toBe(400);
	await v.post('/library?/view', { view: 'list' });
	expect((await v.go('/library?kind=movie')).html).toMatch(/class="list[^]*summary:""/);
});
