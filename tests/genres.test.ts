import { existsSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App, shows, Visitor, visible } from './app.ts';
import { control, KEYS, PEOPLE, plays, seerrState, startStandIns, world } from './stand-ins.ts';

/** What a genre shows first, mixes of genres, actors and directors, and leaving out what somebody watched. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let friend: Visitor;
let boss: Visitor;
const usual = plays.history;
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const titles = (html: string) => [...visible(html).matchAll(/href="\/title\/([\w-]+)" aria-haspopup/g)].map((m) => m[1]);
const [COMEDY, ROMANCE, HORROR, CRIME] = [35, 10749, 27, 80];
const now = new Date().getFullYear();
interface Made { id: number; mediaType: 'movie' | 'tv'; genreIds: number[]; popularity: number; date: string; runs?: boolean; by?: number; voteAverage: number; voteCount: number; originalLanguage: string }
const made = (id: number, mediaType: 'movie' | 'tv', genreIds: number[], age: number, more: Partial<Made> = {}) => {
	const date = `${now - age}-01-02`;
	return { id, mediaType, title: `Title ${id}`, name: `Title ${id}`, releaseDate: date, firstAirDate: date, date, genreIds, popularity: 1000 - id, overview: '', posterPath: '/x.jpg', adult: false, voteAverage: 7, voteCount: 300, originalLanguage: 'en', ...more, ...(more.date ? { releaseDate: more.date, firstAirDate: more.date } : {}) };
};
let all: ReturnType<typeof made>[] = [];
/** The way TMDB looks: a comma is for all of them, and a bar for any. */
const find = (kind: 'movie' | 'tv', q: URLSearchParams) => {
	const fits = (name: string, has: (string | number)[]) => {
		const wanted = q.get(name) ?? '';
		if (!wanted) return true;
		return wanted.includes(',') ? wanted.split(',').every((w) => has.map(String).includes(w)) : wanted.split('|').some((w) => has.map(String).includes(w));
	};
	const [from, to] = [q.get('firstAirDateGte') ?? q.get('primaryReleaseDateGte') ?? '', q.get('firstAirDateLte') ?? q.get('primaryReleaseDateLte') ?? '9'];
	return all.filter((t) => t.mediaType === kind && fits('genre', t.genreIds) && fits('status', [(t as Partial<Made>).runs ? 0 : 3]) && fits(kind === 'tv' ? 'network' : 'studio', [(t as Partial<Made>).by ?? 0]) && t.date >= from && t.date <= to && t.voteAverage >= Number(q.get('voteAverageGte') ?? 0))
		.sort((a, b) => (q.get('sortBy')?.includes('date') ? b.date.localeCompare(a.date) : b.popularity - a.popularity));
};
/** What Seerr found is kept for an hour. */
const fresh = async () => { await app.stop(); await app.start({ LOCAL_LOGIN: 'true' }); };
const asked = (kind = 'movies') => world.browsed.filter((b) => b.startsWith(`/discover/${kind}?`)).map((b) => new URL(b, 'http://x').searchParams);

beforeAll(async () => {
	s = await startStandIns();
	seerrState.requests = [];
	world.find = find;
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const [id, url] of Object.entries({ plex: s.plex, seerr: s.seerr, tautulli: s.tautulli })) await v.post('/manage?/save', { id, url, key: KEYS[id as 'plex'] });
	friend = await as(PEOPLE.friend);
	boss = await as(PEOPLE.admin);
}, 60_000);
beforeEach(() => void (world.browsed = []));
afterAll(async () => {
	Object.assign(world, { find: null, credits: {}, browsed: [] });
	plays.history = usual;
	await app?.stop();
	s?.close();
});

it('finds any of the genres, or only what is all of them', async () => {
	all = [made(1, 'movie', [COMEDY], 1), made(2, 'movie', [ROMANCE], 1), made(3, 'movie', [COMEDY, ROMANCE], 1)];
	const at = `/browse/popular?kind=movie&genre=${COMEDY}&genre=${ROMANCE}`;
	expect(titles((await friend.go(at)).html)).toEqual(['movie-1', 'movie-2', 'movie-3']);
	const { html } = await friend.go(`${at}&mix=all`);
	expect(titles(html)).toEqual(['movie-3']);
	// With one genre there is nothing to mix.
	expect(titles((await friend.go(`/browse/popular?kind=movie&genre=${COMEDY}&mix=all`)).html)).toEqual(['movie-1', 'movie-3']);
});

it('leads to both genres when somebody looks for romcoms', async () => {
	for (const q of ['romcom', 'rom coms', 'Romantic comedy', 'romcom movies']) {
		const { html } = await friend.go(`/search?q=${encodeURIComponent(q)}`);
		expect(shows(html, 'Romantic comedies'), q).toBe(true);
		expect(html).toContain('genre=10749&amp;genre=35&amp;mix=all');
	}
});

it('shows what somebody was in or worked on, with the filters that work on that', async () => {
	const [a, b, c, d, e] = [made(11, 'movie', [COMEDY], 1, { voteAverage: 5 }), made(12, 'movie', [COMEDY, CRIME], 20), made(13, 'movie', [CRIME], 2), made(14, 'movie', [COMEDY], 3), made(15, 'tv', [COMEDY], 2)];
	world.credits = {
		801: { name: 'Nora Vale', cast: [{ ...a, character: 'Ida' }, { ...b, character: 'Mo' }, { ...c, character: 'Jo' }, { ...e, character: 'Self', episodeCount: 1 }], crew: [{ ...d, job: 'Producer' }] },
		802: { name: 'Otto Brandt', cast: [], crew: [{ ...b, job: 'Director' }, { ...c, job: 'Director' }, { ...d, job: 'Director' }] }
	};
	const look = async (rest: string) => (await friend.go(`/browse/popular?kind=movie&who=801-Nora+Vale${rest}`)).html;
	const page = await look('');
	expect(titles(page)).toEqual(['movie-11', 'movie-12', 'movie-13', 'movie-14']);
	// It says what they did when they aren't in it.
	expect(shows(page, `${now - 3} · Producer`)).toBe(true);
	expect(shows(page, 'Movies with Nora Vale')).toBe(true);
	expect(titles(await look(`&genre=${COMEDY}`))).toEqual(['movie-11', 'movie-12', 'movie-14']);
	expect(titles(await look(`&genre=${COMEDY}&genre=${CRIME}&mix=all`))).toEqual(['movie-12']);
	expect(titles(await look('&young=5'))).toEqual(['movie-11', 'movie-13', 'movie-14']);
	expect(titles(await look('&score=6-10'))).toEqual(['movie-12', 'movie-13', 'movie-14']);
	expect(titles(await look(`&skip=${CRIME}`))).toEqual(['movie-11', 'movie-14']);
	expect(titles(await look('&sort=new'))).toEqual(['movie-11', 'movie-13', 'movie-14', 'movie-12']);
	expect(titles(await look(`&year=${now - 2}`))).toEqual(['movie-13']);
	// Both of them in one title, whoever did what.
	const both = await look('&who=802-Otto+Brandt');
	expect(titles(both)).toEqual(['movie-12', 'movie-13', 'movie-14']);
	expect(shows(both, 'Movies with Nora Vale and Otto Brandt')).toBe(true);
	// A director with a genre.
	expect(titles((await friend.go(`/browse/popular?kind=movie&who=802-Otto+Brandt&genre=${COMEDY}`)).html)).toEqual(['movie-12', 'movie-14']);
	// One evening as a guest isn't a part.
	expect(titles((await friend.go('/browse/popular?kind=tv&who=801-Nora+Vale')).html)).toEqual([]);
	// What can't be told there is no filter.
	const odd = await look('&service=8&country=CA&length=0-90&age=PG&with=77-sea&studio=5-Tide');
	expect(titles(odd)).toEqual(['movie-11', 'movie-12', 'movie-13', 'movie-14']);
	for (const word of ['service:[8]', 'age:["PG"]', 'name:"sea"', 'name:"Tide"']) expect(odd).not.toContain(word);
	expect(world.browsed.filter((x) => x.startsWith('/discover/movies?'))).toEqual([]);
});

it('hides what somebody watched, and only for them', async () => {
	// 9101 is a movie and 9201 a show that everybody here has. The show has ten episodes.
	all = [made(9101, 'movie', [COMEDY], 1), made(21, 'movie', [COMEDY], 1), made(9201, 'tv', [COMEDY], 1), made(22, 'tv', [COMEDY], 1)];
	const play = (user_id: number, more: object, watched_status = 1) => ({ user_id, days: 2, percent_complete: 99, watched_status, title: 'x', full_title: 'x', rating_key: 1, media_type: 'episode', ...more });
	const episode = (season: number, n: number, watched = 1) => play(5, { grandparent_rating_key: '201', parent_media_index: season, media_index: n }, watched);
	const most = Array.from({ length: 8 }, (_, i) => episode(1, i + 1));
	plays.history = [play(5, { media_type: 'movie', rating_key: '101' }), ...most, episode(2, 1)] as typeof plays.history;
	const look = async (who: Visitor, kind: string, rest = '&where=unseen') => titles((await who.go(`/browse/popular?kind=${kind}&score=1-10${rest}`)).html);
	expect(await look(friend, 'movie', '')).toHaveLength(2);
	expect(await look(friend, 'movie')).toEqual(['movie-21']);
	// One episode is left.
	expect(await look(friend, 'tv')).toHaveLength(2);
	expect(await look(boss, 'movie')).toHaveLength(2);
	expect(asked().length).toBeGreaterThan(0);
	plays.history = [...plays.history, episode(2, 2)] as typeof plays.history;
	await fresh();
	expect(await look(friend, 'tv')).toEqual(['tv-22']);
	expect(await look(boss, 'tv')).toHaveLength(2);
	// As a row on Home too, where what one of them gets isn't kept for the other.
	for (const v of [boss, friend]) await v.post('/browse/popular?/save', { name: 'Fresh', query: 'kind=movie&score=1-10&where=unseen' });
	for (const v of [boss, friend, boss]) {
		const id = (await v.go('/browse/popular')).html.match(/fav=(\d+)"[^>]*>Fresh</)![1];
		expect((await v.post('/settings/home?/order', { order: `fav${id}.m`, for: 'me' })).status).toBe(200);
		// The titles of a row come after the page, by the number that stands in their place.
		const { html } = await v.go('/');
		const at = html.match(/name:"Fresh",[^}]*?cards:[^(}]*\((\d+)\)/)![1];
		const row = html.slice(html.search(new RegExp(`resolve\\(${at}\\b`))).split('</script>')[0];
		expect([row.includes('movie-21'), /9101|\/title\/101/.test(row)], row.slice(0, 600)).toEqual([true, v === boss]);
	}
	// Without an answer nothing is hidden.
	control.down.tautulli = true;
	try {
		await fresh();
		expect(await look(friend, 'movie')).toHaveLength(2);
	} finally { control.down.tautulli = false; }
}, 60_000);

it('begins a genre with somebody’s own defaults, and with everything when they ask for that', async () => {
	all = [
		made(31, 'movie', [COMEDY], 1), made(32, 'movie', [COMEDY], 20), made(33, 'movie', [COMEDY, HORROR], 1), made(34, 'movie', [COMEDY], 2, { voteAverage: 4 }), made(35, 'movie', [COMEDY], 1, { popularity: 1, date: `${now - 1}-06-01` }), made(36, 'movie', [HORROR], 1),
		made(41, 'tv', [COMEDY], 1), made(42, 'tv', [COMEDY], 25, { runs: true, popularity: 2000 }), made(43, 'tv', [COMEDY], 25)
	];
	await fresh();
	const plain = `/browse/popular?kind=movie&genre=${COMEDY}`;
	expect(titles((await friend.go(plain)).html)).toHaveLength(5);
	expect((await friend.post('/settings/genres?/save', { 'movie.sort': 'new', 'movie.young': '5', 'movie.score': '6-10', 'movie.skip': [String(HORROR)], 'tv.young': '10', 'tv.still': '1', 'movie.who': '801-Nora', 'movie.genre': '80' })).status).toBe(200);
	// The whole address, for whatever stands in front of this site.
	expect((await fetch(app.url + plain, { redirect: 'manual', headers: { cookie: [...friend.cookies].map(([k, v]) => `${k}=${v}`).join('; ') } })).headers.get('location')).toMatch(/^\/browse\/popular\?kind=movie&/);
	const first = await friend.go(plain);
	expect(titles(first.html)).toEqual(['movie-35', 'movie-31']);
	expect(new URL(first.url, 'http://x').search).toBe(`?kind=movie&genre=${COMEDY}&skip=${HORROR}&sort=new&young=5&score=6-10`);
	expect(shows(first.html, 'Your genre defaults are on')).toBe(true);
	expect(shows(first.html, 'Comedy movies') || shows(first.html, 'Custom search')).toBe(true);
	// Older shows that still run are there too.
	const tv = await friend.go(`/browse/popular?kind=tv&genre=${COMEDY}`);
	expect(titles(tv.html)).toEqual(['tv-42', 'tv-41']);
	// The one that was pressed is never left out.
	expect(titles((await friend.go(`/browse/popular?kind=movie&genre=${HORROR}`)).html)).toEqual(['movie-33', 'movie-36']);
	// With everything, and after a change by hand, they stay away.
	const whole = await friend.go(`${plain}&own=1`);
	expect(titles(whole.html)).toHaveLength(5);
	expect(shows(whole.html, 'Your genre defaults are on')).toBe(false);
	expect(shows((await friend.go(`${plain}&young=5`)).html, 'Your genre defaults are on')).toBe(false);
	// A search, a favorite and somebody else never use them.
	expect(titles((await friend.go('/browse/popular?kind=movie')).html).length).toBeGreaterThan(4);
	expect(titles((await friend.go(`${plain}&fav=1`)).html)).toHaveLength(5);
	expect(titles((await boss.go(plain)).html)).toHaveLength(5);
	// They go off again.
	expect((await friend.post('/settings/genres?/save', { off: '1', 'movie.sort': 'new' })).status).toBe(200);
	expect(titles((await friend.go(plain)).html)).toHaveLength(5);
});

it('passes several studios and a channel on, and finds channels by name', async () => {
	all = [made(51, 'movie', [COMEDY], 1, { by: 5 }), made(52, 'movie', [COMEDY], 1, { by: 6 }), made(53, 'movie', [COMEDY], 1, { by: 7 }), made(54, 'tv', [COMEDY], 1, { by: 49 }), made(55, 'tv', [COMEDY], 1, { by: 4 })];
	expect(titles((await friend.go('/browse/popular?kind=movie&studio=5-Tide&studio=6-Harbour')).html)).toEqual(['movie-51', 'movie-52']);
	expect(titles((await friend.go('/browse/popular?kind=tv&channel=49-HBO')).html)).toEqual(['tv-54']);
	const channels = async (q: string) => JSON.parse((await friend.go(`/browse/find?what=channel&q=${q}`)).html) as { id: number; name: string }[];
	expect(await channels('hb')).toEqual([{ id: 49, name: 'HBO' }]);
	expect(await channels('')).toHaveLength(12);
	expect(JSON.parse((await friend.go('/browse/find?what=person&q=ruth')).html)).toContainEqual(expect.objectContaining({ id: 71 }));
});

it.skipIf(!CHROME)('sets them up in the popup, on a computer and on a phone', { timeout: 60_000 }, async () => {
	all = [made(61, 'movie', [COMEDY], 1), made(62, 'movie', [COMEDY], 20)];
	await fresh();
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		for (const width of [1400, 390]) {
			const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
			await context.addCookies([...boss.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
			const page = await context.newPage();
			const errors: string[] = [];
			page.on('pageerror', (e) => errors.push(String(e)));
			const popup = page.locator('dialog[open]');
			const there = () => page.locator('main .grid li').count();
			await page.goto(`${app.url}/browse/popular?kind=movie&genre=${COMEDY}`);
			await page.waitForTimeout(400);
			expect(await there()).toBe(2);
			await page.getByRole('button', { name: 'Genre defaults' }).click();
			await popup.getByRole('combobox', { name: 'Not older than' }).first().selectOption('10');
			await popup.getByRole('button', { name: 'Save' }).click();
			await expect.poll(there).toBe(1);
			expect(await page.getByText('Your genre defaults are on').isVisible()).toBe(true);
			await page.getByRole('link', { name: 'Show everything' }).click();
			await expect.poll(there).toBe(2);
			// What is cleared by hand stays cleared.
			await page.goto(`${app.url}/browse/popular?kind=movie&genre=${COMEDY}`);
			await expect.poll(there).toBe(1);
			await page.waitForTimeout(400);
			if (width < 900) await page.getByRole('button', { name: /^Filters/ }).click();
			await page.getByRole('button', { name: /^More filters/ }).click();
			await popup.getByRole('combobox', { name: 'Not older than' }).selectOption('');
			await popup.getByRole('button', { name: 'Show titles' }).click();
			await expect.poll(there).toBe(2);
			expect(new URL(page.url()).searchParams.get('own')).toBe('1');
			await page.goto(`${app.url}/browse/popular?kind=movie&genre=${COMEDY}`);
			await page.waitForTimeout(400);
			await page.getByRole('button', { name: 'Change', exact: true }).click();
			await popup.getByRole('button', { name: 'Turn off' }).click();
			await expect.poll(there).toBe(2);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
			expect(errors).toEqual([]);
			await context.close();
		}
	} finally { await browser.close(); }
});

/** Passes everything on to a stand-in, until it hangs. */
const gate = (to: string, only: RegExp) => {
	const g = { hangs: false, asked: [] as string[], url: '', close: () => void server.close() };
	const server = createServer((req, res) => {
		if (only.test(req.url!)) {
			g.asked.push(req.url!);
			if (g.hangs) return;
		}
		req.pipe(request(to + req.url, { method: req.method, headers: req.headers }, (r) => (res.writeHead(r.statusCode!, r.headers), r.pipe(res))));
	});
	return new Promise<typeof g>((go) => server.listen(0, '127.0.0.1', () => ((g.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`), go(g))));
};
const connect = async (id: 'plex' | 'tautulli', url: string) => {
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	return v.post('/manage?/save', { id, url, key: KEYS[id] });
};
const took = async (work: () => Promise<unknown>) => { const t = Date.now(); await work(); return Date.now() - t; };

describe('when something doesn’t answer', () => {
	it('opens a genre that is the only thing somebody leaves out', async () => {
		all = [made(36, 'movie', [HORROR], 1)];
		await friend.post('/settings/genres?/save', { 'movie.skip': [String(HORROR)] });
		const page = await friend.go(`/browse/popular?kind=movie&genre=${HORROR}`);
		expect(page.status).toBe(200);
		expect(titles(page.html)).toEqual(['movie-36']);
		// A backup that somebody changed can have the other kind in there.
		const d = new DatabaseSync(`${app.config}/home.db`, { timeout: 5000 });
		d.prepare("UPDATE users SET genre_defaults = ? WHERE genre_defaults != ''").run(JSON.stringify({ movie: 'kind=tv&young=5' }));
		d.close();
		expect(new URL((await friend.go(`/browse/popular?kind=movie&genre=${COMEDY}`)).url, 'http://x').search).toBe(`?kind=movie&genre=${COMEDY}&young=5`);
		await friend.post('/settings/genres?/save', { off: '1' });
	});
	it('waits for Tautulli once for a page, and then not at all for a while', { timeout: 60_000 }, async () => {
		all = Array.from({ length: 1200 }, (_, i) => made(1000 + i, 'movie', i % 10 ? [COMEDY, HORROR] : [COMEDY], 1));
		const g = await gate(s.tautulli, /get_history/);
		await connect('tautulli', g.url);
		await fresh();
		g.hangs = true;
		const at = `/browse/popular?kind=movie&where=unseen&skip=${HORROR}`;
		expect(await took(() => friend.go(at))).toBeLessThan(12_000);
		expect(await took(() => friend.go(at))).toBeLessThan(7000);
		// The languages they watch in, their movies and their episodes.
		expect(g.asked.length).toBeLessThanOrEqual(4);
		await connect('tautulli', s.tautulli);
		g.close();
	});
	it('doesn’t wait for each show when Plex hangs', { timeout: 60_000 }, async () => {
		const g = await gate(s.plex, /allLeaves/);
		await connect('plex', g.url);
		await fresh();
		await new Promise((r) => setTimeout(r, 4000));
		const d = new DatabaseSync(`${app.config}/home.db`, { timeout: 5000 });
		const row = d.prepare("SELECT * FROM items WHERE key = '201'").get() as Record<string, string>;
		const columns = Object.keys(row);
		const add = d.prepare(`INSERT INTO items (${columns.join()}) VALUES (${columns.map(() => '?').join()})`);
		for (let i = 0; i < 60; i++) add.run(...columns.map((c) => ({ ...row, key: String(70_000 + i), guids: `tmdb://${5000 + i}`, title: `Title ${5000 + i}` })[c] ?? null));
		d.close();
		all = Array.from({ length: 1200 }, (_, i) => made(5000 + i, 'tv', [COMEDY], 1));
		plays.history = Array.from({ length: 60 }, (_, i) => ({ user_id: 5, days: 2, percent_complete: 99, watched_status: 1, title: 'x', full_title: 'x', rating_key: 1, media_type: 'episode', grandparent_rating_key: String(70_000 + i), parent_media_index: 1, media_index: 1 })) as never;
		g.hangs = true;
		const at = '/browse/popular?kind=tv&where=unseen';
		let page = { html: '' };
		expect(await took(async () => (page = await friend.go(at)))).toBeLessThan(12_000);
		// Nothing is left out then.
		expect(titles(page.html)).toContain('70000');
		expect(g.asked.length).toBeGreaterThan(0);
		const before = g.asked.length;
		expect(await took(() => friend.go(at))).toBeLessThan(7000);
		expect(g.asked.length).toBe(before);
		await connect('plex', s.plex);
		g.close();
	});
});
