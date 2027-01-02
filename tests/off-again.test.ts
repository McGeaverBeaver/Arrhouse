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
		if (path === '/movie') return void setTimeout(() => say(all.filter((m) => !url.searchParams.get('tmdbId') || m.tmdbId === Number(url.searchParams.get('tmdbId')))), 1000) as never;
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

it('stays off when it’s turned off again while Radarr’s list is still being read', T, async () => {
	// Radarr needs a second for its list, as a long one does.
	const first = turn(boss, true);
	await new Promise((r) => setTimeout(r, 400));
	expect((await turn(boss, false)).status).toBe(200);
	await first;
	expect({ followed: run('SELECT series FROM followed'), added: added() }).toEqual({ followed: [], added: [] });
});
it('says so when Radarr answers with something else than a list', T, async () => {
	for (const odd of [{}, [null], [{}]]) {
		radarr.nonsense = odd;
		const said = await turn(boss, true);
		expect(said.status, JSON.stringify(odd)).toBe(503);
		expect(said.html).toContain('That didn’t work');
	}
	expect(run('SELECT * FROM followed')).toEqual([]);
	expect(added()).toEqual([]);
});
it('notes what came out long before, so a new date doesn’t bring it', T, async () => {
	await turn(boss, true);
	expect(run('SELECT movie FROM followed_movies').map((r) => r.movie)).toContain(7002);
	seerr.parts[1] = { ...OLD[1], releaseDate: day(90) };
	await nextDay();
	expect(added()).toEqual([7003]);
});
