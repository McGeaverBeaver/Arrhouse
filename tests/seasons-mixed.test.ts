import { existsSync } from 'node:fs';
import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns, world } from './stand-ins.ts';

/** Nobody may end up with seasons approved that weren't picked. */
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

const emit = Server.prototype.emit;
const json = { 'content-type': 'application/json' };
/** Seerr approves only after this long, and doesn't mind that nobody waits for the answer anymore. */
let late = 0;
/** Which question about one request is answered later, counted from the first. */
let slow = 0;
let count = 0;
/** How long each change of a request takes, in order. */
let puts: number[] = [];
/** Which change of a request is refused, counted from the first. */
let refuse = 0;
beforeAll(() => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		const on = () => emit.call(this, name, ...rest) as never;
		if (name !== 'request' || req.headers['x-api-key'] !== KEYS.seerr) return on();
		if (late && /\/request\/\d+\/approve$/.test(req.url!)) {
			const r = request();
			return void setTimeout(() => {
				if (r.status === 1) r.status = 2;
				if (!res.destroyed) res.writeHead(200, json).end(JSON.stringify(r));
			}, late) as never;
		}
		if (slow && req.method === 'GET' && /\/request\/\d+$/.test(req.url!) && ++count === slow) return void setTimeout(on, 500) as never;
		if (refuse && req.method === 'PUT' && /\/request\/\d+$/.test(req.url!) && !--refuse) return void res.writeHead(403, json).end('{"message":"Series Quota exceeded"}') as never;
		if (puts.length && req.method === 'PUT' && /\/request\/\d+$/.test(req.url!)) return void setTimeout(on, puts.shift()) as never;
		return on();
	} as typeof emit;
});
beforeEach(() => void ([late, slow, count, puts, refuse] = [0, 0, 0, [], 0]));
afterAll(() => void (Server.prototype.emit = emit));

it('doesn’t approve the others when Seerr needs longer than Arrhouse waits', async () => {
	await ask(1, 2, 3);
	late = 11_500;
	await decide(boss, only(1));
	await new Promise((r) => setTimeout(r, 3000));
	// Still waiting with all of them would be fine too.
	expect([request().status, seasons()]).not.toEqual([2, [1, 2, 3]]);
}, 40_000);

it('doesn’t approve the others when two people choose at the same time', async () => {
	const second = await as(PEOPLE.admin);
	await ask(1, 2, 3);
	// Both read the request first. The first one then finds the second one's season and puts all back, just before the second one's approval.
	[slow, late, puts] = [3, 1200, [300, 500]];
	const first = decide(boss, only(1));
	await new Promise((r) => setTimeout(r, 100));
	const { html } = await decide(second, only(2));
	await first;
	expect([html.includes('Season 2 approved.'), request().status, seasons()]).not.toEqual([true, 2, [1, 2, 3]]);
}, 40_000);

it('lets the first of two decide, and says so to the second', async () => {
	const second = await as(PEOPLE.admin);
	await ask(1, 2, 3);
	late = 800;
	const [one, two] = await Promise.all([decide(boss, only(1)), new Promise<void>((r) => setTimeout(r, 100)).then(() => decide(second, [['choice', 'decline']]))]);
	expect(one.html).toContain('Season 1 approved.');
	expect(two.status).toBe(400);
	expect([request().status, seasons()]).toEqual([2, [1]]);
}, 40_000);

it('leaves only the chosen seasons, and says so, when Seerr never answers in time', async () => {
	await ask(1, 2, 3);
	late = 40_000;
	const { html } = await decide(boss, only(1));
	expect(html).toContain('The request still waits, with only the seasons you picked.');
	expect([request().status, seasons()]).toEqual([1, [1]]);
	// It may still be at it, so nothing else is done there for now.
	expect((await decide(boss, [['choice', 'decline']])).html).toContain('Seerr is still busy with this request.');
	await expect.poll(() => request().status, { timeout: 10_000 }).toBe(2);
	expect(seasons()).toEqual([1]);
}, 60_000);

it('approves nothing when Seerr doesn’t say whether it changed the request', async () => {
	await ask(1, 2, 3);
	puts = [40_000];
	expect((await decide(boss, only(1))).html).toContain('Look at the request again in a few minutes.');
	expect(request().status).toBe(1);
	expect((await decide(boss, [['choice', 'approve']])).html).toContain('Seerr is still busy with this request.');
	expect(request().status).toBe(1);
}, 60_000);

it('says so when the others can’t be put back', async () => {
	await ask(1, 2, 3);
	world.noApproval = true;
	// The second change is the way back.
	refuse = 2;
	expect((await decide(boss, only(1))).html).toContain('Only the seasons you picked are left in the request.');
	expect([request().status, seasons()]).toEqual([1, [1]]);
}, 40_000);

it('keeps the popup open with what became of it', async () => {
	await ask(1, 2, 3);
	world.noApproval = true;
	refuse = 2;
	const browser = await chromium.launch({ executablePath: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync), args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ serviceWorkers: 'block' });
		await context.addCookies([...boss.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/requests`);
		await page.waitForTimeout(700);
		const choose = page.getByRole('button', { name: /^Choose seasons/ });
		await choose.click();
		const popup = page.locator('dialog[open]');
		await popup.getByLabel('Season 1').click();
		await popup.getByRole('button', { name: 'Approve 1 of 3' }).click();
		await expect.poll(() => popup.getByRole('alert').textContent(), { timeout: 5000 }).toContain('Only the seasons you picked are left in the request.');
		expect(await popup.getByLabel('Season 1').count()).toBe(0);
		await popup.getByRole('button', { name: 'Close' }).click();
		// One season is left, so there is nothing to choose anymore.
		await expect.poll(() => choose.count(), { timeout: 5000 }).toBe(0);
	} finally { await browser.close(); }
}, 40_000);
