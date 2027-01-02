/** A long series in the search box, genres by their own name, and the keyboard. Found in a check before 1.0.77. */
import { existsSync } from 'node:fs';
import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { inGroups, together } from '../src/lib/series.ts';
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
	made(7022, 'The Long Tide 2', '1979-01-01'), made(7020, 'Before the Long Tide', '1990-01-01')
];
for (let n = 1; n <= 9; n++) ALL.push(made(7100 + n, `Coral Long Tide ${n}`, `198${n}-01-01`));
for (let n = 0; n < 24; n++) ALL.push(made(70200 + n, `Zeb ${n}`, `19${50 + n}-01-01`));
const SERIES: Record<number, { name: string; movies: number[] }> = { 70: { name: 'Tin Fox Collection', movies: [7004, 7002, 7001, 7003] }, 71: { name: 'The Long Tide Collection', movies: [7022, 9101, 7020, 7101, 7102, 7103, 7104, 7105, 7106, 7107, 7108, 7109] }, 72: { name: 'Hidden Collection', movies: [9301, 7001] } };
const seerr = { asked: [] as string[], slow: 0, down: false, busy: 0, most: 0, quota: {} as object };
const emit = Server.prototype.emit;
const info = (id: number) => {
	const m = seerrState.media.find((m) => m.tmdbId === id && m.mediaType === 'movie');
	return m && { mediaInfo: { ...m, requests: seerrState.requests.filter((r) => r.media === m).map(({ media: _, ...r }) => r) } };
};
function answer(path: string, q: URLSearchParams): object | undefined {
	if (path === '/search') return { results: ALL.filter((t) => ('title' in t ? t.title : t.name)!.toLowerCase().includes(q.get('query')!.toLowerCase())).map((t) => ({ ...t, ...info(t.id) })) };
	const movie = Number(path.match(/^\/movie\/(\d+)$/)?.[1]);
	const of = Object.entries(SERIES).find(([, c]) => c.movies.includes(movie));
	const t = ALL.find((t) => t.id === movie) ?? (movie === 9101 ? made(9101, 'The Long Tide', '2026-01-01') : undefined);
	if (t) return { ...t, ...info(t.id), runtime: 100, genres: [], credits: { cast: [], crew: [] }, relatedVideos: [], collection: of ? { id: Number(of[0]), name: of[1].name } : null };
	const c = SERIES[Number(path.match(/^\/collection\/(\d+)$/)?.[1])];
	if (c) return { ...c, parts: c.movies.map((id) => ({ ...(ALL.find((t) => t.id === id) ?? made(9101, 'The Long Tide', '2026-01-01')), ...info(id) })) };
	if (path === '/user/2/quota') return seerr.quota;
	if (/^\/movie\/702\d\d$/.test(path)) return undefined;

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
		if (name !== 'request' || req.headers['x-api-key'] !== KEYS.seerr || req.method !== 'GET') return emit.call(this, name, ...rest) as never;
		const url = new URL(req.url!, 'http://x');
		const path = url.pathname.replace('/api/v1', '');
		seerr.asked.push(path);
		if (path === '/genres/tv') return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify([{ id: 10762, name: 'Kids' }, { id: 10751, name: 'Family' }])) as never;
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



const see = it.skipIf(!CHROME);
async function onHome<T>(work: (page: import('playwright-core').Page) => Promise<T>) {
	const c = await browser!.newContext({ viewport: { width: 1400, height: 1000 }, serviceWorkers: 'block' });
	try {
		await c.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await c.newPage();
		page.setDefaultTimeout(5000);
		await page.goto(app.url, { waitUntil: 'networkidle' });
		return await work(page);
	} finally {
		await c.close();
	}
}

see('keeps a movie from the library under the search box when its whole name was typed, also in a long series', async () => {
	// Its series has many older movies that match as well.
	expect((await suggest('the long tide', false)).map((f) => f.title)).toContain('The Long Tide');
	await onHome(async (page) => {
		await page.getByRole('combobox').click();
		await page.keyboard.type('long tide');
		await page.getByText('Before the Long Tide').waitFor();
		await page.waitForTimeout(800);
		expect((await page.getByRole('option').allInnerTexts()).map((t) => t.split('\n')[0])).toContain('The Long Tide');
	});
}, 30_000);

it('leads to the genre Kids by its own name', async () => {
	expect((await suggest('kids')).filter((f) => f.who === 'genre').map((f) => f.title)).toContain('Kids shows');
});

see('closes the genres with Escape from inside them too', async () => {
	await onHome(async (page) => {
		await page.getByRole('combobox').click();
		await page.locator('.pick').waitFor();
		await page.keyboard.press('Tab');
		await page.keyboard.press('Escape');
		expect(await page.locator('.pick').count()).toBe(0);
	});
}, 30_000);
