import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { chromium } from 'playwright-core';
import { App, Visitor } from './app.ts';
import { control, KEYS, LIBRARY, OUTSIDE, PEOPLE, seerrState, startStandIns, type Persona } from './stand-ins.ts';

/** Gaps that were found by comparing this app with the bug reports of a similar one. */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const SECOND: Persona = { sub: 'u-second', name: 'Robin Second', email: 'robin@example.com', groups: ['arrhouse-admins'] };
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
const closers: (() => void)[] = [];
const as = async (p: Persona) => { control.person = p; const v = new Visitor(app.url); await v.go('/'); return v; };
const listen = async (h: (req: IncomingMessage, res: ServerResponse, body: string) => void) => {
	const s = createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)).on('end', () => h(req, res, b)); });
	await new Promise<void>((d) => s.listen(0, '127.0.0.1', d));
	closers.push(() => s.close());
	return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
};
/** Passes everything on, unless a test answers or holds back the answer itself. */
const front = (to: () => string, special: (req: IncomingMessage, res: ServerResponse) => number | true) =>
	listen(async (req, res, body) => {
		const what = special(req, res);
		if (what === true) return;
		const h = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length'].includes(k))) as Record<string, string>;
		const r = await fetch(to() + req.url, { method: req.method, headers: h, body: body || undefined, redirect: 'manual' });
		const text = await r.text();
		if (what) await new Promise((d) => setTimeout(d, what));
		res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'application/json' }).end(r.status === 204 ? undefined : text);
	});
const db = <T>(q: string) => { const d = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 }); try { return d.prepare(q).all() as T[]; } finally { d.close(); } };
const until = async (c: () => boolean | Promise<boolean>) => { for (let i = 0; i < 60; i++) { if (await c()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('too long\n' + app.log); };
let slowApprove = 0;
let calendar: object[] | null = null;
let sonarrDown = false;
const item = (key: string, type: 'movie' | 'show', title: string, guids: string[]) => ({ ratingKey: key, type, title, year: 2020, summary: 'x', thumb: `/t/${key}`, art: `/a/${key}`, addedAt: 1, Guid: guids.map((id) => ({ id })) }) as never;

beforeAll(async () => {
	services = await startStandIns();
	LIBRARY['1'].items.push(item('150', 'movie', 'Same Number Movie', ['tmdb://502']));
	LIBRARY['2'].items.push(item('250', 'show', 'Harbourmouth', ['tvdb://8250', 'tmdb://502']), item('251', 'show', 'Unrelated Show', ['tvdb://8251', 'tmdb://503']), item('252', 'show', 'Kitchen Rivals', ['tvdb://8252', 'tmdb://77252']));
	const seerr = await front(() => services.seerr, (req) => (/\/approve$/.test(req.url!) ? slowApprove : 0));
	const sonarr = await front(() => services.sonarr, (req, res) => {
		if (sonarrDown) return (res.writeHead(500).end(), true);
		if (calendar && req.url!.startsWith('/api/v3/calendar')) return (res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(calendar)), true);
		return 0;
	});
	app = await new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr, OWNER: 'alex@example.com' }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-viewer': 'arrhouse-users', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-admins' });
	for (const [id, url] of Object.entries({ plex: services.plex, sonarr, radarr: services.radarr, seerr })) expect((await local.post('/manage?/save', { id, url, key: KEYS[id as 'plex'] })).html).toContain('Saved. Connected');
	owner = await as(PEOPLE.admin);
	await until(async () => (await owner.go('/')).html.includes('The Long Tide'));
}, 60_000);
afterAll(async () => { await app.stop(); services.close(); closers.forEach((c) => c()); });

it('a show in the library is found although a movie there has the same TMDB number', async () => {
	const dana = await as(PEOPLE.friend);
	const r = await dana.go('/title/tv-502');
	expect(r.url).toBe('/title/250');
});
it('a movie that is coming does not open a show with the same TMDB number', async () => {
	const { html } = await owner.go('/');
	const entry = html.match(/title:"Deep Field"[^]*?href:"([^"]*)"/);
	expect(entry?.[1]).toBe('/title/movie-503');
});
it('an admin who may only manage connections cannot make the site hand over the Plex token', async () => {
	const seen: string[] = [];
	const evil = await listen((req, res, body) => { seen.push(`${req.url} ${body}`); res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ version: '3', commitTag: 'x' })); });
	await as(SECOND);
	await owner.post('/manage/people', { id: SECOND.sub, giving: '1', part: 'connections' });
	const robin = await as(SECOND);
	const r = await robin.post('/manage?/fill', { url: evil });
	expect(r.status).toBeLessThan(500);
	expect(seen.some((s) => s.includes(KEYS.plex)), 'token sent to the typed address').toBe(false);
});
it.skipIf(!CHROME)('two shows with the same name on one day do not break Home', async () => {
	const at = new Date(Date.now() + 5 * 60_000).toISOString();
	const ep = (tvdbId: number, n: number) => ({ title: 'Pilot', seasonNumber: 1, episodeNumber: n, airDateUtc: at, series: { title: 'Kitchen Rivals', tvdbId } });
	calendar = [ep(8201, 3), ep(8252, 4)];
	await owner.post('/manage?/save', { id: 'sonarr', url: (db<{ value: string }>("SELECT value FROM settings WHERE name='url:sonarr'"))[0].value, key: KEYS.sonarr });
	await new Promise((r) => setTimeout(r, 500));
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const ctx = await browser.newContext();
		await ctx.addCookies([...owner.cookies].map(([name, value]) => ({ name, value, url: app.url })));
		const page = await ctx.newPage();
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
		await page.goto(app.url);
		await page.waitForTimeout(1500);
		expect(errors.filter((e) => /each_key/.test(e))).toEqual([]);
	} finally { await browser.close(); }
}, 40_000);
it('an evening with several episodes is ready once all of them are there, and only for who may see them', async () => {
	const url = db<{ value: string }>("SELECT value FROM settings WHERE name='url:sonarr'")[0].value;
	const at = new Date(Date.now() + 60_000).toISOString();
	const line = async (v: Visitor, ...numbers: number[]) => {
		calendar = numbers.map((n) => ({ title: 'Pilot', seasonNumber: 2, episodeNumber: n, airDateUtc: at, series: { title: 'Little Foxes', tvdbId: 8202 } }));
		await owner.post('/manage?/save', { id: 'sonarr', url, key: KEYS.sonarr });
		await new Promise((r) => setTimeout(r, 500));
		return (await v.go('/')).html.match(/title:"Little Foxes",time:[^{}]*play:"([^"]*)"/)?.[1];
	};
	try {
		expect(await line(owner, 4, 5)).toContain('%2Flibrary%2Fmetadata%2F202e0');
		expect(await line(owner, 4, 5, 6)).toBe('');
		expect(await line(owner, 3, 4)).toBe('');
	} finally { calendar = null; }
});
it('a slow approval still counts against the limit', async () => {
	await owner.post('/manage/people', { id: PEOPLE.friend.sub, rules: 'own', apps: 'on', movies: 'auto', movieMax: '1', shows: 'seerr', days: '30' });
	slowApprove = 11_000;
	const dana = await as(PEOPLE.friend);
	const r = await dana.post('/title/movie-501?/request', { title: 'movie-501' });
	slowApprove = 0;
	expect(seerrState.requests.at(-1)?.status).toBe(2);
	expect(db('SELECT * FROM approvals').length).toBe(1);
}, 40_000);
it('a title that comes out tomorrow is not out this evening', async () => {
	const local = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
	const utc = new Date().toISOString().slice(0, 10);
	// Between 7 PM and midnight in New York it is tomorrow in UTC. At other times this takes the day after.
	const tomorrow = utc > local ? utc : new Date(Date.now() + 864e5).toISOString().slice(0, 10);
	Object.assign(OUTSIDE.find((t) => t.id === 504)!, { releaseDate: tomorrow });
	const { html } = await owner.go('/title/movie-504');
	expect(html).toContain('Comes out');
});
it('groups that were emptied stay empty', async () => {
	await owner.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: '', 'groups-viewer': '', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-admins' });
	const { html } = await owner.go('/manage/sign-in');
	const dana = new Visitor(app.url); control.person = PEOPLE.friend;
	const got = await dana.go('/');
	await owner.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: '', 'groups-viewer': 'arrhouse-users', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-admins' });
	expect(got.url).toBe('/auth/problem');
});
it('limits in Seerr stay when plex.tv is down after a restart', async () => {
	await as(PEOPLE.family);
	await owner.post('/manage/people', { id: PEOPLE.family.sub, account: 'sam.plex@example.com', rules: 'own', apps: 'on', movies: 'no', shows: 'no', days: '30' });
	const sam = () => seerrState.users.find((u) => u.id === 3)!.permissions;
	const limited = sam();
	expect(limited).not.toBe(32 | 128);
	await app.stop();
	control.down.tv = true;
	await app.start({ LOCAL_LOGIN: 'false' });
	await new Promise((r) => setTimeout(r, 2500));
	control.down.tv = false;
	expect(sam()).toBe(limited);
}, 30_000);
it.skipIf(!CHROME)('all seven days of the week show, and today until it is over, on a computer too', async () => {
	// The site's own clock, which isn't the one of these tests.
	const [h, m] = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/New_York' }).split(':').map(Number);
	const midnight = Math.floor(Date.now() / 60_000 - h * 60 - m) * 60_000;
	const ep = (at: number) => ({ title: 'Pilot', seasonNumber: 1, episodeNumber: 3, airDateUtc: new Date(at).toISOString(), series: { title: 'Kitchen Rivals', tvdbId: 8201 } });
	const sonarr = db<{ value: string }>("SELECT value FROM settings WHERE name='url:sonarr'")[0].value;
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
	try {
		const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
		await ctx.addCookies([...owner.cookies].map(([name, value]) => ({ name, value, url: app.url })));
		const page = await ctx.newPage();
		const days = async (at: number) => {
			calendar = [ep(at)];
			await owner.post('/manage?/save', { id: 'sonarr', url: sonarr, key: KEYS.sonarr });
			await new Promise((r) => setTimeout(r, 500));
			await page.goto(app.url);
			return (await page.locator('.day:visible').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
		};
		const empty = await days(midnight + 3 * 864e5 + 72e5);
		expect(empty).toHaveLength(7);
		expect(empty[0]).toMatch(/^Today .*Nothing new$/);
		expect(empty.filter((t) => t.endsWith('Nothing new')).length).toBeGreaterThanOrEqual(5);
		// What was on just after midnight is still there in the evening.
		expect((await days(midnight + 60_000))[0]).toMatch(/^Today .*Kitchen Rivals/);
	} finally { await browser.close(); calendar = null; }
}, 30_000);
it('a week that could not be read is not shown as an empty one to an admin', async () => {
	await app.stop();
	sonarrDown = true;
	await app.start({ LOCAL_LOGIN: 'false' });
	await new Promise((r) => setTimeout(r, 1500));
	const { html } = await owner.go('/');
	sonarrDown = false;
	expect(html).toMatch(/Sonarr (can’t|didn)/);
}, 30_000);
it('a missing URL base is not called a login page', async () => {
	const base = await listen((_, res) => res.writeHead(307, { location: '/sonarr/api/v3/system/status' }).end());
	const r = await owner.post('/manage?/test', { id: 'sonarr', url: base, key: 'k' });
	expect(r.html).toMatch(/\/sonarr/);
});
