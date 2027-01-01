import { existsSync } from 'node:fs';
import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, shows, Visitor, visible } from './app.ts';
import { control, KEYS, PEOPLE, plays, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';

/** Whether shows go on: what Home leaves out, and the marks everywhere else. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let friend: Visitor;
const usual = plays.history;
const emit = Server.prototype.emit;
/** The looks at one show, how many were under way at once, and how Seerr does. */
const looks = { asked: [] as number[], now: 0, most: 0, wait: 20, broken: false };
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const connect = (id: 'plex' | 'sonarr' | 'seerr' | 'tautulli') => owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
/** The shows in both rows of Home, popular first. */
const rows = async (v: Visitor) =>
	[...(await v.go('/')).html.matchAll(/resolve\((\d+), \(\) => \[\{cards:\[(.*?)\],more:(true|false)\}/gs)].sort((a, b) => Number(a[1]) - Number(b[1])).map((m) => [...m[2].matchAll(/key:"(movie|tv)-(\d+)"/g)].map((k) => ({ kind: k[1], id: Number(k[2]) })));
/** Some of each, and two that nobody can look up. */
const says = (id: number) => (id === 20_005 || id === 20_021 ? 'gone' : ['Returning Series', 'In Production', 'Ended', 'Canceled', 'Planned', 'Ended'][(id - 20_000) % 6]);

beforeAll(async () => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		const id = name === 'request' && Number(req.url!.match(/^\/api\/v1\/tv\/(2\d{4})$/)?.[1]);
		if (!id) return emit.call(this, name, ...rest) as never;
		looks.asked.push(id);
		looks.most = Math.max(looks.most, ++looks.now);
		setTimeout(() => {
			looks.now--;
			if (looks.broken || says(id) === 'gone') res.writeHead(500, { 'content-type': 'application/json' }).end('{"message":"Unable to retrieve"}');
			else emit.call(this, name, ...rest);
		}, looks.wait);
		return true as never;
	} as typeof emit;
	s = await startStandIns();
	// Shows of the coming week are looked up too, and one of them is gone. Here that is counted.
	control.calendar = [];
	seerrState.requests = [];
	world.titles = Array.from({ length: 120 }, (_, n) => worldTitle(20_000 + n, n % 8 < 4 ? 'movie' : 'tv', 'en'));
	world.runs = Object.fromEntries(Array.from({ length: 120 }, (_, n) => [20_000 + n, says(20_000 + n)]));
	app = await new App({ PLEX_TV_URL: s.tv }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await connect('plex');
	await connect('sonarr');
}, 60_000);
beforeEach(() => void Object.assign(looks, { asked: [], most: 0, wait: 20, broken: false }));
afterAll(async () => {
	Server.prototype.emit = emit;
	Object.assign(world, { titles: [], library: {}, asked: [], browsed: [], runs: {} });
	plays.history = usual;
	control.calendar = null;
	await app?.stop();
	s?.close();
});

it('goes by Sonarr for a show of the library, and by TMDB where Seerr is connected', async () => {
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await owner.post('/auth/local', { code: app.code() });
	await expect.poll(async () => shows((await owner.go('/title/201')).html, 'Ended')).toBe(true);
	world.runs[9201] = 'Canceled';
	await connect('seerr');
	await connect('tautulli');
	expect(JSON.parse((await owner.go('/title/201/extras')).html)).toMatchObject({ run: 'cancelled' });
	expect(shows((await owner.go('/title/201')).html, 'Cancelled')).toBe(true);
	friend = await as(PEOPLE.friend);
});

it('suggests no show on Home that is over, or that nobody can look up', async () => {
	let both: Awaited<ReturnType<typeof rows>> = [];
	await expect.poll(async () => (both = await rows(friend)).map((r) => r.length > 5), { timeout: 10_000 }).toEqual([true, true]);
	const met = [0, 0];
	for (let i = 0; i < 6; i++) {
		for (const row of both) expect(row.filter((t) => t.kind === 'tv').map((t) => says(t.id)).filter((x) => ['Ended', 'Canceled', 'gone'].includes(x))).toEqual([]);
		both.forEach((row, n) => void (met[n] += row.filter((t) => t.kind === 'tv').length));
		await friend.post('/?/others', { row: i % 2 ? 'popular' : 'forYou' });
		both = await rows(friend);
	}
	// The ones that go on are there, in both.
	for (const n of met) expect(n).toBeGreaterThan(3);
});

it('asks about each show once, a few at a time, and remembers that over a restart', async () => {
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	friend = await as(PEOPLE.friend);
	await expect.poll(async () => (await rows(friend)).every((r) => r.length > 5), { timeout: 15_000 }).toBe(true);
	await new Promise((r) => setTimeout(r, 1000));
	// What can't be looked up isn't remembered, and then rests for an hour.
	expect(looks.asked.filter((id) => says(id) !== 'gone')).toEqual([]);
	expect(new Set(looks.asked).size).toBe(looks.asked.length);
	expect(looks.most).toBeLessThanOrEqual(4);
});

it('has them all on the full pages, with a mark, and clearly in the preview and on the page of a show', async () => {
	const { html } = await friend.go('/browse/popular?kind=tv');
	for (const id of [20_012, 20_014, 20_015]) expect(visible(html)).toContain(`/title/tv-${id}"`);
	for (const word of ['Running', 'Ended', 'Cancelled']) expect(shows(html, word)).toBe(true);
	for (const [id, word] of [[20_012, 'Running'], [20_007, 'Running'], [20_014, 'Ended'], [20_015, 'Cancelled']] as const) {
		expect(shows((await friend.go(`/title/tv-${id}`)).html, word)).toBe(true);
		expect(JSON.parse((await friend.go(`/title/tv-${id}/extras`)).html)).toMatchObject({ run: word.toLowerCase() });
	}
	// One that hasn't begun gets no mark, and neither does a movie.
	expect(JSON.parse((await friend.go('/title/tv-20004/extras')).html)).toMatchObject({ run: '' });
	expect(JSON.parse((await friend.go('/title/movie-20001/extras')).html)).toMatchObject({ run: '' });
});

it('can show only the shows that go on, or that are over', async () => {
	const on = async (path: string) => {
		const { html } = await friend.go(path);
		return [...new Set([...visible(html).matchAll(/href="\/title\/tv-(2\d{4})"/g)].map((m) => says(Number(m[1]))))].sort();
	};
	// For you is a list of our own, and nobody has looked at these shows before.
	expect(await on('/browse/for-you?kind=tv&state=0')).toEqual(['In Production', 'Returning Series']);
	expect(await on('/browse/for-you?kind=tv&state=3')).toEqual(['Ended']);
	expect(await on('/browse/for-you?kind=tv&state=4&state=3&sort=title')).toEqual(['Canceled', 'Ended']);
	// It's only for shows.
	for (const kind of ['movie', 'all']) {
		const { html } = await friend.go(`/browse/for-you?kind=${kind}&state=3`);
		expect(shows(html, 'Any status')).toBe(false);
		expect(shows(html, 'Clear')).toBe(false);
	}
	expect(shows((await friend.go('/browse/for-you?kind=tv')).html, 'Any status')).toBe(true);
	// Popular right now leaves it to Seerr. What is in production counts as running, as on the marks.
	await friend.go('/browse/popular?kind=tv&state=0');
	expect(new URL(world.browsed.at(-1)!, 'http://x').searchParams.get('status')).toBe('0|2');
	// It can be saved, and one from before this still fits.
	await friend.post('/browse/for-you?/save', { name: 'Over', query: 'kind=tv&state=3&state=4' });
	expect((await friend.go('/browse/for-you?kind=tv')).html).toContain('kind=tv&state=3&state=4');
	await friend.post('/browse/popular?/save', { name: 'New ones', query: 'kind=tv&state=2' });
	expect((await friend.go('/browse/popular?kind=tv')).html).toContain('kind=tv&state=0');
});

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!CHROME)('adds the marks later when they have to be looked up, without holding up the page', async () => {
	world.titles.push(...Array.from({ length: 12 }, (_, n) => worldTitle(21_000 + n, 'tv', 'en')));
	for (let n = 0; n < 12; n++) world.runs[21_000 + n] = ['Returning Series', 'Canceled'][n % 2];
	looks.wait = 400;
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext();
		await context.addCookies([...friend.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		page.setDefaultTimeout(8000);
		await page.goto(`${app.url}/browse/popular?kind=tv&sort=score&page=2`, { waitUntil: 'commit' });
		const card = page.locator('li', { has: page.locator('a[href="/title/tv-21000"]') });
		await card.waitFor();
		expect(await card.getByText('Running').count()).toBe(0);
		await card.getByText('Running').waitFor();
		await page.locator('a[href="/title/tv-21001"]').click();
		await page.locator('dialog[open]').getByText('Cancelled', { exact: true }).waitFor();
	} finally {
		await browser.close();
	}
}, 30_000);

it('goes on without them while Seerr can’t look them up, and doesn’t keep asking', async () => {
	looks.broken = true;
	world.titles = [...Array.from({ length: 40 }, (_, n) => worldTitle(22_000 + n, 'tv', 'en')), ...Array.from({ length: 40 }, (_, n) => worldTitle(23_000 + n, 'movie', 'en'))];
	await connect('seerr');
	const other = await as(PEOPLE.family);
	for (let i = 0; i < 6; i++) await other.go('/');
	await new Promise((r) => setTimeout(r, 1000));
	const [popular] = await rows(other);
	expect(popular.length).toBeGreaterThan(5);
	expect(popular.every((t) => t.kind === 'movie')).toBe(true);
	expect((await other.go('/browse/popular?kind=tv')).status).toBe(200);
	// Nobody could look, which isn't the same as no shows.
	const { html } = await friend.go('/browse/for-you?kind=tv&state=0');
	expect(shows(html, 'We can’t look that up right now.')).toBe(true);
	expect(html).toContain('id="filters"');
	// Three failures, and what was on its way by then.
	expect(looks.asked.length).toBeLessThanOrEqual(8);
}, 30_000);
