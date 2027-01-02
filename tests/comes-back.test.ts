import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, startStandIns } from './stand-ins.ts';

/** The page of a movie series, and adding its new movies without bringing back what was removed. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let boss: Visitor;
let dana: Visitor;
const emit = Server.prototype.emit;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const year = (n: number) => day(n).slice(0, 4);
interface Movie { id: number; title: string; releaseDate: string }
const OLD: Movie[] = [{ id: 7001, title: 'Tin Fox', releaseDate: '2020-05-01' }, { id: 7002, title: 'Tin Fox 2', releaseDate: '2022-05-01' }];
const NEXT: Movie = { id: 7003, title: 'Tin Fox Returns', releaseDate: day(400) };
const PROFILES = [{ id: 4, name: 'HD 1080p' }, { id: 6, name: 'Ultra HD 4K' }];
const seerr = { parts: [] as Movie[], blocked: [] as number[], down: false, server: { id: 0, is4k: false, isDefault: true, activeProfileId: 6, activeDirectory: '/data/movies/' } };
const radarr = { lost: 0, nonsense: null as unknown, late: false, hang: false, has: [] as number[], added: [] as { tmdbId: number; qualityProfileId: number; rootFolderPath: string; monitored: boolean; minimumAvailability: string }[], down: false, refuse: false };
const run = (query: string) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try { return db.prepare(query).all() as Record<string, string | number>[]; } finally { db.close(); }
};
/** As if a day went by. */
const nextDay = async () => {
	run('UPDATE followed SET checked = 0');
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await expect.poll(() => run('SELECT checked FROM followed WHERE checked = 0').length, { timeout: 8000 }).toBe(0);
};
const turn = (who: Visitor, on: boolean) => who.post('/series/70?/follow', on ? { on: 'on' } : {});
const added = () => radarr.added.map((m) => m.tmdbId);
const text = async (who: Visitor) => wordsOf((await who.go('/series/70')).html).replace(/\s+/g, ' ');

beforeAll(async () => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		const key = name === 'request' ? req.headers['x-api-key'] : '';
		const on = () => emit.call(this, name, ...rest) as never;
		if (key !== KEYS.seerr && key !== KEYS.radarr) return on();
		const url = new URL(req.url!, 'http://x');
		const say = (body: unknown, status = 200) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body)) as never;
		if (key === KEYS.seerr) {
			const path = url.pathname.replace('/api/v1', '');
			if (/^\/(collection|service)\//.test(path) && seerr.down) return say({ message: 'Unable to retrieve' }, 500);
			if (path === '/collection/70') return say({ id: 70, name: 'Tin Fox Collection', overview: 'A fox made of tin.', backdropPath: null, parts: seerr.parts.map((m) => ({ ...m, mediaType: 'movie', overview: '', posterPath: '/harp.jpg', adult: false })) });
			if (path === '/service/radarr') return say([seerr.server]);
			if (/^\/blocklist$|^\/blacklist$/.test(path)) return say({ pageInfo: { pages: 1, page: 1, results: seerr.blocked.length }, results: seerr.blocked.map((id, i) => ({ id: i + 1, tmdbId: id, mediaType: 'movie', title: 'x', createdAt: '2026-01-01T00:00:00Z' })) });
			return on();
		}
		const path = url.pathname.replace('/api/v3', '');
		if (radarr.hang) return undefined as never;
		if (radarr.down) return say({ message: 'down' }, 503);
		if (radarr.nonsense !== null && path === '/movie' && req.method === 'GET') return say(radarr.nonsense);
		if (path === '/movie' && req.method === 'POST') {
			let body = '';
			req.on('data', (d) => (body += d)).on('end', () => {
				if (radarr.refuse) return say({ message: 'no' }, 500);
				const m = JSON.parse(body);
				radarr.added.push(m);
				if (radarr.has.includes(m.tmdbId)) return say([{ errorMessage: 'This movie has already been added' }], 400);
				radarr.has.push(m.tmdbId);
				if (radarr.late) return say({ message: 'database is locked' }, 500);
				say(m, 201);
			});
			return undefined as never;
		}
		const all = radarr.has.map((id) => ({ id: id + 1, tmdbId: id, title: `Movie ${id}`, monitored: true, qualityProfileId: 4 }));
		if (path === '/movie') return say(all.filter((m) => !url.searchParams.get('tmdbId') || m.tmdbId === Number(url.searchParams.get('tmdbId'))));
		if (path === '/movie/lookup') return say([...seerr.parts].filter((m) => m.id !== radarr.lost && url.searchParams.get('term') === `tmdb:${m.id}`).map((m) => ({ title: m.title, tmdbId: m.id })));
		if (path === '/qualityprofile') return say(PROFILES);
		if (path === '/rootfolder') return say([{ path: '/data/kids' }, { path: '/data/movies' }]);
		return on();
	} as typeof emit;
	s = await startStandIns();
	resetSeerr();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins', 'groups-family': 'arrhouse-family', 'groups-viewer': 'arrhouse-users' });
	for (const id of ['plex', 'seerr', 'radarr'] as const) await v.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	const as = async (who: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
		control.person = who;
		const one = new Visitor(app.url);
		await one.go('/auth/login?with=authentik');
		return one;
	};
	boss = await as(PEOPLE.admin);
	dana = await as(PEOPLE.friend);
}, 60_000);
beforeEach(async () => {
	Object.assign(seerr, { parts: [...OLD, NEXT], blocked: [], down: false });
	seerr.server.activeProfileId = 6;
	Object.assign(radarr, { has: [7001], lost: 0, nonsense: null, late: false, hang: false, added: [], down: false, refuse: false });
	run('DELETE FROM followed');
	run('DELETE FROM followed_movies');
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
}, 30_000);
afterAll(async () => {
	Server.prototype.emit = emit;
	await app?.stop();
	s?.close();
});


const T = { timeout: 90_000 };
it('doesn’t bring back a movie that was in Radarr for days, when another one couldn’t be added before it', T, async () => {
	// Seerr uses a quality that Radarr doesn't have, so every look stops at 7003 and never comes to 7004.
	seerr.server.activeProfileId = 99;
	seerr.parts.push({ id: 7004, title: 'Tin Fox 4', releaseDate: day(800) });
	radarr.has = [7001, 7004];
	await turn(boss, true);
	await nextDay();
	radarr.has = [7001];
	seerr.server.activeProfileId = 6;
	await nextDay();
	expect(added()).toEqual([7003]);
});
it('doesn’t bring back a movie that was in Radarr while Seerr didn’t answer', T, async () => {
	await turn(boss, true);
	seerr.parts.push({ id: 7004, title: 'Tin Fox 4', releaseDate: day(800) });
	radarr.has.push(7004);
	seerr.down = true;
	await nextDay();
	radarr.has = [7001];
	seerr.down = false;
	await nextDay();
	expect(added()).toEqual([7003]);
});
it('doesn’t add a movie twice when Radarr took it but answered with an error', T, async () => {
	radarr.late = true;
	await turn(boss, true);
	expect(radarr.has).toContain(7003);
	radarr.late = false;
	radarr.has = [7001];
	await nextDay();
	expect(added()).toEqual([7003]);
});
it('still adds a movie whose date was wrong in the past and moved to later', T, async () => {
	seerr.parts = [...OLD, { ...NEXT, releaseDate: day(-20) }];
	await turn(boss, true);
	seerr.parts[2] = { ...NEXT, releaseDate: day(200) };
	await nextDay();
	expect(added()).toEqual([7003]);
});
it('notes what is in Radarr with every look at it, also when no series is followed', T, async () => {
	radarr.has = [7001, 7003];
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await expect.poll(() => run('SELECT movie FROM followed_movies').map((r) => r.movie), { timeout: 8000 }).toEqual([7001, 7003]);
	radarr.has = [7001];
	await turn(boss, true);
	expect(added()).toEqual([]);
});
it('adds the others when one of them can’t be added', T, async () => {
	seerr.parts.push({ id: 7004, title: 'Tin Fox 4', releaseDate: day(800) });
	const lost = seerr.parts.findIndex((m) => m.id === 7003);
	radarr.lost = 7003;
	try {
		await turn(boss, true);
		expect(added()).toEqual([7004]);
		expect(await text(boss)).toContain('It didn’t work last time');
	} finally { radarr.lost = 0; }
	await nextDay();
	expect(added()).toEqual([7004, seerr.parts[lost].id]);
});
it('turns off at once while Radarr doesn’t answer', T, async () => {
	await turn(boss, true);
	run('UPDATE followed SET checked = 0');
	radarr.hang = true;
	try {
		await app.stop();
		await app.start({ LOCAL_LOGIN: 'true' });
		await new Promise((r) => setTimeout(r, 500));
		const begun = Date.now();
		expect((await turn(boss, false)).status).toBe(200);
		expect(Date.now() - begun).toBeLessThan(3000);
		expect(run('SELECT * FROM followed')).toEqual([]);
	} finally { radarr.hang = false; }
});
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
it.skipIf(!CHROME)('puts the switch back when it was refused, and doesn’t lead to the page it’s on', T, async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	try {
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
		await context.addCookies([...boss.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
		const page = await context.newPage();
		await page.goto(`${app.url}/series/70`);
		const box = page.getByRole('switch', { name: /Add new movies by itself/ });
		radarr.down = true;
		await box.click();
		await page.getByText('That didn’t work').waitFor();
		await expect.poll(() => box.isChecked()).toBe(false);
		radarr.down = false;
		await box.click();
		await page.getByText('New movies are added by themselves.').waitFor();
		expect(await box.isChecked()).toBe(true);
		await page.getByRole('heading', { name: 'Tin Fox 2' }).click();
		const sheet = page.getByRole('dialog');
		await sheet.getByRole('link', { name: /Details|More/ }).or(sheet.getByRole('heading')).first().waitFor();
		await new Promise((r) => setTimeout(r, 700));
		expect(await sheet.innerText()).not.toContain('Go to the series');
	} finally { await browser.close(); }
});
