import { existsSync } from 'node:fs';
import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { datedFirst, inGroups, together } from '../src/lib/series.ts';
import type { SeriesList, Suggestion } from '../src/lib/types.ts';
import { App, Visitor, shows, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns } from './stand-ins.ts';

/** Movies of a series: their order in search, asking for all of them, and what somebody has left. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
let browser: Browser | undefined;
const CHROME = ['/usr/bin/google-chrome', '/opt/google/chrome/chrome', '/usr/bin/chromium'].find((p) => existsSync(p));

const made = (id: number, title: string, date: string, mediaType = 'movie') => ({
	id, mediaType, ...(mediaType === 'tv' ? { name: title, firstAirDate: date } : { title, releaseDate: date }), overview: '', posterPath: '/harp.jpg', backdropPath: '/harp-wide.jpg', adult: false, voteAverage: 7, voteCount: 500, popularity: 5
});
const ALL = [
	made(7004, 'Tin Fox 4', '2099-05-01'), made(7010, 'Tin Foxglove', '2021-05-01'), made(7002, 'Tin Fox 2', '2022-05-01'), made(7011, 'Tin Fox Tales', '2021-01-01', 'tv'), made(7001, 'Tin Fox', '2020-05-01'), made(7003, 'Tin Fox Returns', '2024-05-01'),
	made(7022, 'The Long Tide 2', '2025-01-01'), made(7020, 'Before the Long Tide', '1990-01-01')
];
const SERIES: Record<number, { name: string; movies: number[] }> = { 70: { name: 'Tin Fox Collection', movies: [7004, 7002, 7001, 7003] }, 71: { name: 'The Long Tide Collection', movies: [7022, 9101, 7020] } };
const seerr = { asked: [] as string[], slow: 0, down: false, busy: 0, most: 0, refuse: 0, quota: {} as object };
const emit = Server.prototype.emit;
const info = (id: number) => {
	const m = seerrState.media.find((m) => m.tmdbId === id && m.mediaType === 'movie');
	return m && { mediaInfo: { ...m, requests: seerrState.requests.filter((r) => r.media === m).map(({ media: _, ...r }) => r) } };
};
function answer(path: string, q: URLSearchParams): object | undefined {
	if (path === '/search') return { results: ALL.filter((t) => ('title' in t ? t.title : t.name)!.toLowerCase().includes(q.get('query')!.toLowerCase())).map((t) => ({ ...t, ...info(t.id) })) };
	const movie = Number(path.match(/^\/movie\/(\d+)$/)?.[1]);
	const of = Object.entries(SERIES).find(([, c]) => c.movies.includes(movie));
	const t = ALL.find((t) => t.id === movie) ?? (movie === 9101 ? made(9101, 'The Long Tide', '2001-01-01') : undefined);
	if (t) return { ...t, ...info(t.id), runtime: 100, genres: [], credits: { cast: [], crew: [] }, relatedVideos: [], collection: of ? { id: Number(of[0]), name: of[1].name } : null };
	const c = SERIES[Number(path.match(/^\/collection\/(\d+)$/)?.[1])];
	if (c) return { ...c, parts: c.movies.map((id) => ({ ...(ALL.find((t) => t.id === id) ?? made(9101, 'The Long Tide', '2001-01-01')), ...info(id) })) };
	if (path === '/user/2/quota') return seerr.quota;

}
const looks = () => seerr.asked.filter((a) => /^\/(movie\/70|collection\/)\d+$/.test(a));
const suggest = async (q: string, more = true): Promise<Suggestion[]> => JSON.parse((await friend.go(`/search/suggest?q=${encodeURIComponent(q)}${more ? '&more' : ''}`)).html);
const list = async (id = 70): Promise<SeriesList> => JSON.parse((await friend.go(`/series/${id}/list`)).html);
const ask = (movies: (string | number)[], who = friend) => who.post('/title/movie-7001?/request', { title: 'series-70', movie: movies.map((m) => (typeof m === 'number' ? `movie-${m}` : m)) });
const requested = () => seerrState.requests.map((r) => r.media.tmdbId);
/** Puts somebody's request away again, also for Arrhouse. */
async function fresh() {
	resetSeerr();
	seerr.quota = { movie: {}, tv: {} };
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
}

beforeAll(async () => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		if (name === 'request' && req.headers['x-api-key'] === KEYS.seerr && req.method === 'POST' && req.url === '/api/v1/request' && seerr.refuse-- > 0) return void res.writeHead(403, { 'content-type': 'application/json' }).end('{"message":"This media is blocklisted."}') as never;
		if (name !== 'request' || req.headers['x-api-key'] !== KEYS.seerr || req.method !== 'GET') return emit.call(this, name, ...rest) as never;
		const url = new URL(req.url!, 'http://x');
		const path = url.pathname.replace('/api/v1', '');
		seerr.asked.push(path);
		const found = answer(path, url.searchParams);
		if (!found) return emit.call(this, name, ...rest) as never;
		const look = /^\/(movie\/70|collection\/)/.test(path);
		if (look) seerr.most = Math.max(seerr.most, ++seerr.busy);
		return void setTimeout(() => {
			if (look) seerr.busy--;
			const no = look && seerr.down;
			res.writeHead(no ? 500 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(no ? { message: 'Unable to retrieve' } : found));
		}, look ? seerr.slow : 0) as never;
	} as typeof emit;
	s = await startStandIns();
	resetSeerr();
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
beforeEach(async () => {
	Object.assign(seerr, { slow: 0, down: false, most: 0 });
	await fresh();
	seerr.asked = [];
}, 30_000);
afterAll(async () => {
	Server.prototype.emit = emit;
	await browser?.close();
	await app?.stop();
	s?.close();
});

it('puts a series together where its first movie was found, and nothing in between', () => {
	const place = (at: number, id = 1) => ({ id, name: 'x', at, of: 4 });
	const found = [{ key: 'c', place: place(3) }, { key: 'other' }, { key: 'a', place: place(0) }, { key: 'z', place: place(1, 2) }, { key: 'b', place: place(1) }];
	expect(together(found).map((t) => t.key).join()).toBe('a,b,c,other,z');
	expect(inGroups(found).map((g) => [g.series?.id ?? 0, g.titles.map((t) => t.key).join()])).toEqual([[1, 'a,b,c'], [0, 'other,z']]);
	expect(inGroups([])).toEqual([]);
});

it('knows the series of what somebody types, asks each thing once, and never more than four at a time', async () => {
	seerr.slow = 30;
	const found = await suggest('tin fox');
	expect(Object.fromEntries(found.map((f) => [f.key, f.place?.at]))).toEqual({ 'movie-7001': 0, 'movie-7002': 1, 'movie-7003': 2, 'movie-7004': 3, 'movie-7010': undefined, 'tv-7011': undefined });
	expect(together(found).map((f) => f.key).slice(0, 4)).toEqual(['movie-7001', 'movie-7002', 'movie-7003', 'movie-7004']);
	expect(new Set(looks()).size).toBe(looks().length);
	expect(looks().length).toBeLessThanOrEqual(6);
	expect(seerr.most).toBeLessThanOrEqual(4);
	const before = looks().length;
	await suggest('tin fox');
	await suggest('tin fo');
	expect(looks()).toHaveLength(before);
});

it('shows suggestions without waiting long for a slow Seerr, and leaves it alone when it fails', async () => {
	seerr.slow = 3000;
	const start = Date.now();
	expect((await suggest('tin fox')).length).toBe(6);
	expect(Date.now() - start).toBeLessThan(2600);
	await fresh();
	Object.assign(seerr, { slow: 0, down: true, asked: [] });
	expect((await suggest('tin fox')).length).toBe(6);
	const before = looks().length;
	await suggest('tin fox');
	expect(looks()).toHaveLength(before);
}, 30_000);

it('puts a movie from the library where it belongs among the others', async () => {
	const { html } = await friend.go('/search?q=long+tide');
	const places = ['Before the Long Tide', 'The Long Tide 2'].map((t) => html.includes(t));
	expect(places).toEqual([true, true]);
	if (!browser) return;
	const rows = await look('/search?q=long+tide', (page) => page.locator('.series').first().locator('h3').allTextContents());
	expect(rows.map((r) => r.trim())).toEqual(['Before the Long Tide', 'The Long Tide', 'The Long Tide 2']);
});

it('lists the series in order, and says what is here, what was asked for and what isn’t out yet', async () => {
	expect(await ask([7002])).toMatchObject({ status: 200 });
	const { name, movies, left } = await list();
	expect([name, left]).toEqual(['Tin Fox series', null]);
	expect(movies.map((m) => [m.key, m.canRequest, m.soon])).toEqual([['movie-7001', true, false], ['movie-7002', false, false], ['movie-7003', true, false], ['movie-7004', true, true]]);
	const other = await list(71);
	expect(other.movies.map((m) => m.canRequest)).toEqual([true, false, true]);
	for (const id of ['0', 'x', '70/..', '1e3']) expect((await friend.go(`/series/${id}/list`)).status).toBe(404);
	expect((await fetch(`${app.url}/series/70`, { redirect: 'manual' })).status).toBe(303);
});

it('asks for all that was ticked, one after the other, and stops when nothing is left', async () => {
	seerr.quota = { movie: { limit: 5, used: 3, remaining: 2, days: 7, restricted: false }, tv: {} };
	expect((await list()).left).toMatchObject({ most: 5, left: 2, days: 7 });
	const { html } = await ask([7001, 7002, 7003]);
	expect(html).toContain('Requested 2 movies. You’ve reached your request limit for now.');
	expect(requested()).toEqual([7001, 7002]);
	// The same again asks for nothing twice.
	expect((await ask([7001, 7002])).html).toContain('nothing left to request');
	expect(requested()).toHaveLength(2);
});

it('goes on when somebody else was quicker with one of them', async () => {
	seerrState.media.push({ id: 90, tmdbId: 7001, mediaType: 'movie', status: 2, seasons: [], downloadStatus: [] });
	const at = new Date().toISOString();
	await list();
	seerrState.requests.push({ id: 900, status: 1, type: 'movie', is4k: false, createdAt: at, updatedAt: at, media: seerrState.media.at(-1)!, seasons: [], requestedBy: seerrState.users[2] } as never);
	const { html } = await ask([7001, 7002]);
	expect(html).toContain('Requested 1 movie.');
	expect(html).not.toContain('Someone has already');
	expect(requested()).toEqual([7001, 7002]);
	// What can't be had is named.
	seerr.refuse = 1;
	expect((await ask([7003, 7004])).html).toContain('Requested 1 movie. Tin Fox Returns can’t be requested.');
	expect(requested()).toEqual([7001, 7002, 7004]);
});

it('takes nothing but movies, and not from somebody who may not ask', async () => {
	for (const bad of [['tv-7011'], ['movie-7001', 'x'], ['movie-0x1'], Array.from({ length: 61 }, (_, i) => i + 1)]) expect((await ask(bad)).status).toBe(400);
	seerrState.users[1].permissions = 0;
	await fresh2();
	expect((await ask([7001])).html).toContain('isn’t allowed to request movies');
	expect((await list()).movies.some((m) => m.canRequest)).toBe(false);
	expect(requested()).toEqual([]);
});
const fresh2 = async () => {
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
};

it('counts requests in total and this month, and says what is left', async () => {
	const words = async () => wordsOf((await friend.go('/settings')).html, ' ').replace(/\s+/g, ' ');
	await ask([7001, 7002]);
	const old = seerrState.requests[0] as { createdAt: string };
	old.createdAt = '2020-01-01T00:00:00.000Z';
	await fresh2();
	if (!browser) return;
	const read = () => look('/settings', (page) => page.locator('.counts').innerText());
	const all = (await read()).replace(/\s+/g, ' ');
	expect(all).toContain('Requests in total 2 This month 1');
	expect(await look('/settings', (page) => page.getByRole('img', { name: 'Unlimited' }).count())).toBe(2);
	seerr.quota = { movie: { limit: 5, used: 5, remaining: 0, days: 7, restricted: true }, tv: { limit: 3, used: 1, remaining: 2, days: 30, restricted: false } };
	await fresh2();
	const some = (await read()).replace(/\s+/g, ' ');
	expect(some).toContain('0 of 5 in 7 days More from ');
	expect(some).toContain('2 of 3 in 30 days');
	expect(await words()).not.toMatch(/Seerr/);
}, 30_000);

it('leads to a genre by its name', async () => {
	expect((await suggest('drama', false)).slice(0, 1)).toMatchObject([{ title: 'Drama movies', who: 'genre', top: true, href: '/browse/popular?kind=movie&genre=18' }]);
	expect((await suggest('action')).filter((f) => f.who === 'genre').map((f) => f.title)).toEqual(['Action movies', 'Action & Adventure shows']);
	expect((await suggest('tin fox')).some((f) => f.who === 'genre')).toBe(false);
	expect(shows((await friend.go('/search?q=Drama')).html, 'Drama movies')).toBe(true);
	expect(JSON.parse((await friend.go('/search/genres')).html)).toMatchObject({ movie: [{ name: 'Action' }, { name: 'Drama' }, { name: 'TV Movie' }], tv: [{ id: 10759 }] });
	expect((await fetch(`${app.url}/search/genres`, { redirect: 'manual' })).status).toBe(303);
});

async function look<T>(at: string, work: (page: import('playwright-core').Page) => Promise<T>, width = 1400): Promise<T> {
	const context = await browser!.newContext({ viewport: { width, height: 1000 }, serviceWorkers: 'block' });
	try {
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		const wrong: string[] = [];
		page.on('pageerror', (e) => wrong.push(e.message));
		await page.goto(app.url + at, { waitUntil: 'networkidle' });
		const found = await work(page);
		expect(wrong).toEqual([]);
		return found;
	} finally {
		await context.close();
	}
}

it.skipIf(!CHROME)('asks for a series from the page of one of its movies, without what isn’t out yet', async () => {
	seerr.quota = { movie: { limit: 5, used: 2, remaining: 3, days: 7, restricted: false }, tv: {} };
	await look('/title/movie-7002', async (page) => {
		const row = page.locator('section', { has: page.getByRole('heading', { name: 'Tin Fox series' }) });
		expect(await row.locator('li a').evaluateAll((all) => all.map((a) => a.getAttribute('href')!.split('/').at(-1)))).toEqual(['movie-7001', 'movie-7002', 'movie-7003', 'movie-7004']);
		await page.getByRole('button', { name: 'Request the full Tin Fox series' }).first().click();
		const box = page.getByRole('dialog', { name: 'Tin Fox series' });
		await box.waitFor();
		// Whoever closes it is back where they were.
		await box.getByRole('button', { name: 'Close' }).click();
		expect(await page.evaluate(() => document.activeElement!.getAttribute('aria-label'))).toBe('Request the full Tin Fox series');
		await page.keyboard.press('Enter');
		await box.waitFor();
		expect(await box.getByRole('checkbox').evaluateAll((all) => all.map((c) => (c as HTMLInputElement).checked))).toEqual([true, true, true, false]);
		expect(await box.innerText()).toContain('Uses 3 of the 3 movies you have left.');
		await box.getByRole('checkbox').nth(3).click();
		expect(await box.getByRole('button', { name: /^Request 4/ }).isDisabled()).toBe(true);
		await box.getByRole('checkbox').nth(3).click();
		await box.getByRole('checkbox').nth(0).click();
		seerrState.users[1].left = 9;
		await box.getByRole('button', { name: /^Request 2/ }).click();
		await page.getByText('Requested 2 movies.').first().waitFor({ timeout: 5000 });
		expect(await box.isVisible()).toBe(false);
	});
	expect(requested()).toEqual([7002, 7003]);
}, 30_000);

it.skipIf(!CHROME)('shows genres in the empty search box, and a series in one piece under it', async () => {
	await look('/', async (page) => {
		page.setDefaultTimeout(5000);
		const box = page.getByRole('combobox');
		await box.click();
		await page.locator('.pick').getByRole('button', { name: 'TV shows' }).click();
		expect(await page.getByRole('link', { name: 'Action & Adventure' }).getAttribute('href')).toBe('/browse/popular?kind=tv&genre=10759');
		// By keyboard too.
		await box.press('Escape');
		expect(await page.locator('.pick').count()).toBe(0);
		await box.press('ArrowDown');
		await page.locator('.pick').waitFor();
		await box.press('Tab');
		expect(await page.evaluate(() => document.activeElement!.textContent)).toBe('Movies');
		await box.focus();
		await box.pressSequentially('tin fox');
		await page.getByText('Tin Fox Returns').waitFor();
		await page.waitForTimeout(400);
		const found = (await page.getByRole('option').allInnerTexts()).map((t) => t.split('\n')[0]);
		expect(found.slice(0, 6).filter((t) => /^Tin Fox( \d| Returns)?$/.test(t))).toEqual(['Tin Fox', 'Tin Fox 2', 'Tin Fox Returns', 'Tin Fox 4']);
		const at = ['Tin Fox', 'Tin Fox 2', 'Tin Fox Returns', 'Tin Fox 4'].map((t) => found.indexOf(t));
		expect(at[3] - at[0]).toBe(3);
		// Both answers name the genre, and it still shows once.
		await box.fill('drama');
		await page.getByText('Drama movies').first().waitFor();
		await page.waitForTimeout(500);
		expect(await page.getByText('Drama movies').count()).toBe(1);
	});
}, 30_000);

it.skipIf(!CHROME)('shows every movie of a series, also those that the search didn’t find', async () => {
	SERIES[70].movies.push(9101);
	SERIES[71].movies = [7022, 7020];
	try {
		const box = (q: string) => look(`/search?q=${q}`, (page) => page.locator('.series').first().evaluate((e) => ({ text: e.querySelector('header')!.textContent, movies: [...e.querySelectorAll('h3')].map((h) => h.textContent!.trim()) })));
		const { text, movies } = await box('tin+fox');
		expect(text).toContain('5 movies');
		expect(movies).toEqual(['The Long Tide', 'Tin Fox', 'Tin Fox 2', 'Tin Fox Returns', 'Tin Fox 4']);
		expect(text).toContain('Request full series');
		// Nothing of it can be asked for anymore.
		for (const id of [7003, 7004]) {
			const media = { id, tmdbId: id, mediaType: 'movie', status: 3, seasons: [], downloadStatus: [] };
			seerrState.media.push(media as never);
			seerrState.requests.push({ id, status: 2, type: 'movie', is4k: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), media, seasons: [], requestedBy: seerrState.users[2] } as never);
		}
		expect((await ask([7001, 7002])).html).toContain('Requested 2 movies.');
		expect((await list()).movies.map((m) => m.canRequest)).not.toContain(true);
		expect((await box('tin+fox')).text).not.toContain('Request full series');
	} finally {
		SERIES[70].movies.pop();
		SERIES[71].movies = [7022, 9101, 7020];
	}
});

it('puts what nobody knows the year of at the end, but not what is here or in a series', () => {
	const one = (title: string, meta: string, more: object = {}) => ({ title, meta, play: '', ...more });
	const list = [one('a', 'Movie'), one('b', 'Movie · 1997'), one('c', 'Movie', { play: 'x' }), one('d', 'Movie', { place: { id: 1, name: 'x', at: 1, of: 2 } }), one('e', 'Show · 2099')];
	expect(datedFirst(list).map((t) => t.title).join('')).toBe('bcdea');
});
