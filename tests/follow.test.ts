import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
const radarr = { has: [] as number[], added: [] as { tmdbId: number; qualityProfileId: number; rootFolderPath: string; monitored: boolean; minimumAvailability: string }[], down: false, refuse: false };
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
		if (radarr.down) return say({ message: 'down' }, 503);
		if (path === '/movie' && req.method === 'POST') {
			let body = '';
			req.on('data', (d) => (body += d)).on('end', () => {
				if (radarr.refuse) return say({ message: 'no' }, 500);
				const m = JSON.parse(body);
				radarr.added.push(m);
				radarr.has.push(m.tmdbId);
				say(m, 201);
			});
			return undefined as never;
		}
		const all = radarr.has.map((id) => ({ id: id + 1, tmdbId: id, title: `Movie ${id}`, monitored: true, qualityProfileId: 4 }));
		if (path === '/movie') return say(all.filter((m) => !url.searchParams.get('tmdbId') || m.tmdbId === Number(url.searchParams.get('tmdbId'))));
		if (path === '/movie/lookup') return say([...seerr.parts].filter((m) => url.searchParams.get('term') === `tmdb:${m.id}`).map((m) => ({ title: m.title, tmdbId: m.id })));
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
	Object.assign(radarr, { has: [7001], added: [], down: false, refuse: false });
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

it('has a page with every movie, and the switch only for who manages movies', async () => {
	const mine = await text(dana);
	expect(mine).toMatch(/Tin Fox series 3 movies · None in the library A fox made of tin\..*Request full series.*Tin Fox .*Tin Fox 2 .*Tin Fox Returns/);
	expect((await dana.go('/series/70')).html).not.toMatch(/Add new movies|Sonarr|Radarr/);
	expect(await text(boss)).toContain(`Add new movies by itself Next: Tin Fox Returns, in ${year(400)}. Movies you removed don’t come back.`.replace('itself Next', 'itselfNext'));
	expect((await turn(dana, true)).status).toBe(403);
	expect(run('SELECT * FROM followed')).toEqual([]);
	expect((await dana.go('/series/0')).status).toBe(404);
});

it('adds only what comes out later, in the quality and folder of Seerr, and once', async () => {
	expect((await turn(boss, true)).status).toBe(200);
	expect(radarr.added).toMatchObject([{ tmdbId: 7003, qualityProfileId: 6, rootFolderPath: '/data/movies', monitored: true, minimumAvailability: 'released' }]);
	expect((await boss.go('/series/70')).html).toMatch(/role="switch"[^>]*checked/);
	expect(run('SELECT action FROM audit ORDER BY id DESC LIMIT 2').map((a) => a.action)).toEqual(['Added Tin Fox Returns to Radarr, in Ultra HD 4K, because Tin Fox series is followed', 'Turned on new movies by themselves for Tin Fox series']);
	// Everything is removed, by somebody or by a cleanup.
	radarr.has = [];
	await nextDay();
	expect(added()).toEqual([7003]);
	// A new one comes, and one without a date waits for one.
	seerr.parts.push({ id: 7004, title: 'Tin Fox 4', releaseDate: '' });
	await nextDay();
	expect(added()).toEqual([7003]);
	seerr.parts[3].releaseDate = day(900);
	await nextDay();
	expect(added()).toEqual([7003, 7004]);
	// Off and on again brings nothing back.
	radarr.has = [];
	await turn(boss, false);
	await turn(boss, true);
	expect(added()).toEqual([7003, 7004]);
	await turn(boss, false);
	seerr.parts.push({ id: 7005, title: 'Tin Fox 5', releaseDate: day(1200) });
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await new Promise((r) => setTimeout(r, 1000));
	expect(added()).toEqual([7003, 7004]);
}, 60_000);

it('leaves alone what was there already, what is blocked, and old ones that join the series later', async () => {
	radarr.has = [7001, 7003];
	seerr.blocked = [7006];
	seerr.parts.push({ id: 7006, title: 'Tin Fox 6', releaseDate: day(500) });
	await turn(boss, true);
	radarr.has = [];
	seerr.parts.push({ id: 7007, title: 'Before the Tin Fox', releaseDate: '1999-01-01' });
	await nextDay();
	expect(added()).toEqual([]);
	// It may come once nobody blocks it anymore.
	seerr.blocked = [];
	await nextDay();
	expect(added()).toEqual([7006]);
}, 60_000);

it('tries again the next day when something doesn’t answer, and says so', async () => {
	radarr.refuse = true;
	await turn(boss, true);
	expect(await text(boss)).toContain('It didn’t work last time:');
	radarr.refuse = false;
	radarr.down = true;
	await nextDay();
	radarr.down = false;
	seerr.down = true;
	await nextDay();
	seerr.down = false;
	expect(added()).toEqual([]);
	// Another quality than Radarr has is never guessed.
	seerr.server.activeProfileId = 99;
	await nextDay();
	expect(added()).toEqual([]);
	expect(await text(boss)).toContain('Radarr doesn’t have the quality or folder that Seerr uses.');
	seerr.server.activeProfileId = 4;
	await nextDay();
	expect(added()).toEqual([7003]);
	expect(await text(boss)).not.toContain('It didn’t work last time');
}, 60_000);

it('turns nothing on without knowing what is there', async () => {
	radarr.down = true;
	expect((await turn(boss, true)).status).toBe(503);
	radarr.down = false;
	seerr.down = true;
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	expect((await turn(boss, true)).status).toBeGreaterThan(500);
	expect(run('SELECT * FROM followed')).toEqual([]);
});
