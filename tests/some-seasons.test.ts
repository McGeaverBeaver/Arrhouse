import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns, world } from './stand-ins.ts';

/** Approving only some seasons of a request, and the whole cast and the genres on a title's page. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let boss: Visitor;
let dana: Visitor;
const as = async (who: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = who;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
/** Another of these for every test, because the app remembers what it saw. */
let next = 7000;
const CHROME = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const request = () => seerrState.requests.find((r) => r.media.tmdbId === 502)!;
const seasons = () => request().seasons.map((x) => x.seasonNumber);
const ask = async (...wanted: number[]) => {
	const body = new URLSearchParams([['title', 'tv-502'], ...wanted.map((n) => ['season', String(n)])]);
	expect((await dana.go('/title/tv-502?/request', { method: 'POST', headers: { origin: app.url, 'content-type': 'application/x-www-form-urlencoded' }, body })).html).toContain('waiting for approval');
};
const decide = (who: Visitor, data: [string, string][]) => who.go('/requests?/decide', { method: 'POST', headers: { origin: app.url, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams([['id', String(request().id)], ...data]) });
const only = (...n: number[]): [string, string][] => [['choice', 'approve'], ...n.map((x): [string, string] => ['season', String(x)])];

beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins', 'groups-family': 'arrhouse-family', 'groups-viewer': 'arrhouse-users' });
	for (const id of ['plex', 'seerr'] as const) await v.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	for (let i = 0; i < 100 && !(await v.go('/')).html.includes('The Long Tide'); i++) await new Promise((r) => setTimeout(r, 100));
	boss = await as(PEOPLE.admin);
	dana = await as(PEOPLE.friend);
}, 60_000);
beforeEach(async () => {
	resetSeerr();
	seerrState.next = next += 100;
	seerrState.requests = [];
	[world.keepsSeasons, world.noApproval, world.extras] = [false, false, 0];
	// It forgets what was asked for in the last test.
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
}, 30_000);
afterAll(async () => {
	[world.keepsSeasons, world.noApproval, world.extras] = [false, false, 0];
	await app?.stop();
	s?.close();
});

it('approves only the chosen seasons, and leaves the others free', async () => {
	await ask(1, 2, 3, 4);
	expect(wordsOf((await boss.go('/requests')).html)).toMatch(/Approve\s*Choose seasons\s*Decline/);
	// Only for whoever decides.
	expect((await dana.go('/requests')).html).not.toContain('Choose seasons');
	expect((await decide(dana, only(1))).status).toBe(403);
	const { html } = await decide(boss, only(2, 1));
	expect(html).toContain('Seasons 1 and 2 approved.');
	expect([request().status, seasons()]).toEqual([2, [1, 2]]);
	expect(wordsOf((await boss.go('/manage/changes')).html)).toContain('Approved seasons 1 and 2 of the request for Harbourmouth by Dana');
	// The rest can be asked for again, by the same person.
	await ask(3);
	expect(seerrState.requests.map((r) => [r.status, r.seasons.map((x) => x.seasonNumber)])).toEqual([[2, [1, 2]], [1, [3]]]);
	// One season leaves nothing to choose.
	expect((await boss.go('/requests')).html).not.toContain('Choose seasons');
});

it('keeps what was set in Seerr, and takes another quality along', async () => {
	await ask(1, 2, 3);
	Object.assign(request(), { rootFolder: '/data/tv/kids', tags: [7] });
	await decide(boss, [...only(1), ['quality', '6']]);
	expect(request().changed).toEqual({ mediaType: 'tv', serverId: 1, profileId: 6, rootFolder: '/data/tv/kids', tags: [7], seasons: [1] });
	expect([request().status, seasons()]).toEqual([2, [1]]);
});

it('approves everything as before', async () => {
	await ask(1, 2);
	await decide(boss, only(1, 2));
	expect([request().status, seasons(), request().changed]).toEqual([2, [1, 2], undefined]);
});

it('approves nothing when something is off', async () => {
	await ask(1, 2, 3);
	// A season nobody asked for, nonsense, and declining a part.
	for (const data of [only(1, 4), only(0), [['choice', 'approve'], ['season', 'x']], [['choice', 'decline'], ['season', '1']]] as [string, string][][]) expect((await decide(boss, data)).status).toBe(400);
	expect([request().status, seasons(), request().changed]).toEqual([1, [1, 2, 3], undefined]);
	// Seerr answers that all is well, and keeps the others.
	world.keepsSeasons = true;
	expect((await decide(boss, only(1))).status).toBe(400);
	expect([request().status, seasons()]).toEqual([1, [1, 2, 3]]);
	world.keepsSeasons = false;
	// It can't be approved, so the others come back.
	world.noApproval = true;
	expect((await decide(boss, only(1))).status).toBe(400);
	expect([request().status, seasons()]).toEqual([1, [1, 2, 3]]);
	// Somebody else was faster.
	world.noApproval = false;
	request().status = 2;
	expect((await decide(boss, only(1))).status).toBe(400);
	expect(seasons()).toEqual([1, 2, 3]);
});

it('never approves the others when Seerr did it and answered too late', async () => {
	await ask(1, 2, 3);
	world.noApproval = 'late';
	expect((await decide(boss, only(1))).html).toContain('Season 1 approved.');
	expect([request().status, seasons(), (request().changed as { seasons: number[] }).seasons]).toEqual([2, [1], [1]]);
});

it('puts the others back when only the change was answered with a failure', async () => {
	await ask(1, 2, 3);
	world.keepsSeasons = 'late';
	expect((await decide(boss, only(1))).status).toBe(400);
	expect([request().status, seasons()]).toEqual([1, [1, 2, 3]]);
});

it('calls the specials by their name', async () => {
	await ask(1, 2);
	request().seasons.push({ seasonNumber: 0, status: 1 } as never);
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	expect((await decide(boss, only(0, 1))).html).toContain('Season 1 and the specials approved.');
	expect(wordsOf((await boss.go('/manage/changes')).html)).toContain('Approved season 1 and the specials of the request');
});

it('works in the popup', async () => {
	await ask(1, 2, 3);
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
		await context.addCookies([...boss.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/requests`);
		await page.waitForTimeout(700);
		await page.getByRole('button', { name: /^Choose seasons/ }).click();
		const popup = page.locator('dialog[open]');
		await popup.getByLabel('Season 3').click();
		await popup.getByLabel('Season 1').click();
		await popup.getByRole('button', { name: 'Approve 2 of 3' }).click();
		await expect.poll(() => request().status, { timeout: 5000 }).toBe(2);
		expect(seasons()).toEqual([1, 3]);
		await expect.poll(() => popup.count()).toBe(0);
		await expect.poll(() => page.getByText('Seasons 1 and 3 approved.').count()).toBeGreaterThan(0);
	} finally { await browser.close(); }
}, 30_000);

it('shows the whole cast and leads to the genres', async () => {
	world.extras = 9;
	const { html } = await dana.go('/title/movie-603');
	expect(html).toMatch(/<a class="genre[^"]*" href="\/browse\/popular\?kind=movie&amp;genre=18" data-sveltekit-preload-data="off">Drama<\/a>/);
	expect(wordsOf(html).replace(/\s+/g, ' ')).toContain('Movie · 2025 · Drama · Comedy · 1 h 44 min');
	const more = async (key: string) => (await dana.go(`/title/${key}/__data.json`)).html;
	expect(await more('movie-603')).toContain('Extra 9');
	expect(await more('101')).toContain('/browse/popular?kind=movie&genre=35');
	expect((await dana.go('/browse/popular?kind=movie&genre=18')).status).toBe(200);
});
