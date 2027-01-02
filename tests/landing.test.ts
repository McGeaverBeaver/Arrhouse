import { createECDH, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
// @ts-expect-error It has no types.
import ece from 'http_ece';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, LIBRARY, PEOPLE, resetSeerr, seerrState, startStandIns } from './stand-ins.ts';

/** Seerr calls something available as soon as the file is there. It can only be watched once it is in Plex. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let dana: Visitor;
let round = 1000;
const phone = createECDH('prime256v1');
phone.generateKeys();
const auth = randomBytes(16);
const sql = (query: string, ...values: (string | number)[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try { return db.prepare(query).all(...values) as Record<string, number>[]; } finally { db.close(); }
};
const pushed = () => readFileSync(join(app.config, 'pushed.txt'), 'utf8').split('\n').filter(Boolean).map((l) => (JSON.parse(String(ece.decrypt(Buffer.from((JSON.parse(l) as { body: string }).body, 'base64'), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') }))) as { body: string }).body);
const heard = async (...news: string[]) => {
	await expect.poll(pushed, { timeout: 4000 }).toEqual(news);
	await new Promise((r) => setTimeout(r, 200));
	expect(pushed()).toEqual(news);
};
/** Everything is read again, as it is every few minutes. */
const again = async () => {
	await app.stop();
	await app.start({ PUSH_FILE: join(app.config, 'pushed.txt'), LOCAL_LOGIN: 'true' });
};
const LATE = 'Downloaded, but not in Plex yet';
const said = async (v: Visitor, path: string) => wordsOf((await v.go(path)).html);
const movies = LIBRARY['1'].items;
const film = { ...movies[0], ratingKey: '150', title: 'Harlan’s Crossing', Guid: [{ id: 'tmdb://504' }] };

beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr, NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins', 'groups-viewer': 'arrhouse-users' });
	for (const id of ['plex', 'seerr'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	for (let i = 0; i < 100 && !(await owner.go('/')).html.includes('The Long Tide'); i++) await new Promise((r) => setTimeout(r, 100));
	await app.stop();
	await app.start({ PUSH_FILE: join(app.config, 'pushed.txt'), LOCAL_LOGIN: 'true' });
	control.person = PEOPLE.friend;
	dana = new Visitor(app.url);
	await dana.go('/auth/login?with=authentik');
	// Makes the key of this site.
	await dana.go('/push');
	const body = JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/dana', keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
	expect((await dana.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(200);
}, 60_000);
afterAll(async () => {
	await app?.stop();
	s?.close();
});
beforeEach(() => {
	resetSeerr();
	seerrState.users[1].permissions = 32 | 128;
	LIBRARY['1'].items = [...movies];
	// A number that no request had before.
	seerrState.next = round += 100;
	sql('DELETE FROM landing');
	writeFileSync(join(app.config, 'pushed.txt'), '');
});

it('says the same everywhere until Plex has the movie, and only then that it is ready', async () => {
	await dana.post('/title/movie-504?/request', { title: 'movie-504' });
	Object.assign(seerrState.requests.at(-1)!, { status: 5 }).media.status = 5;
	await again();
	for (const path of ['/', '/requests?show=mine', '/requests', '/title/movie-504']) expect(await said(dana, path), path).toContain(LATE);
	// Still waited for, so it isn't among the finished ones.
	expect(await said(owner, '/requests')).toMatch(new RegExp(`Not here yet.*${LATE}`, 's'));
	expect(await said(dana, '/title/movie-504')).toMatch(/Requested\s*Approved\s*Downloaded\s*Ready/);
	await heard();
	LIBRARY['1'].items = [...movies, film];
	await again();
	await heard('It’s ready to watch.');
	for (const path of ['/', '/requests?show=mine']) expect(await said(dana, path), path).not.toContain(LATE);
	await again();
	await heard('It’s ready to watch.');
});
it('goes by the season, for a show that Plex already has', async () => {
	// Kitchen Rivals has no season 7 in Plex.
	const ask = (id: number, season: number) => seerrState.requests.push({ id, type: 'tv', status: 5, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), requestedBy: seerrState.users[1], seasons: [{ seasonNumber: season, status: 5 }], media: { id, tmdbId: 9201, mediaType: 'tv', status: 5, seasons: [{ seasonNumber: season, status: 5 }], downloadStatus: [] } } as never);
	ask(901, 7);
	ask(902, 1);
	await again();
	await heard('It’s ready to watch.');
	expect(sql('SELECT request_id FROM landing').map((l) => l.request_id)).toEqual([901]);
	expect(await said(dana, '/requests?show=mine')).toMatch(new RegExp(`Season 7\\s*${LATE}`));
});
it('doesn’t wait forever for what Plex never shows by that number', async () => {
	await dana.post('/title/movie-504?/request', { title: 'movie-504' });
	Object.assign(seerrState.requests.at(-1)!, { status: 5 }).media.status = 5;
	await again();
	await expect.poll(() => sql('SELECT * FROM landing').length, { timeout: 4000 }).toBe(1);
	await heard();
	sql('UPDATE landing SET at = at - 90000000');
	await again();
	await heard('It’s downloaded, but not in Plex yet.');
	expect(await said(owner, '/requests')).toMatch(new RegExp(`Finished lately.*${LATE}`, 's'));
	await again();
	await heard('It’s downloaded, but not in Plex yet.');
});
it('doesn’t wait for a library that isn’t shared with whoever asked', async () => {
	LIBRARY['3'].items.push({ ...film, ratingKey: '350' } as never);
	try {
		await dana.post('/title/movie-504?/request', { title: 'movie-504' });
		Object.assign(seerrState.requests.at(-1)!, { status: 5 }).media.status = 5;
		await again();
		await expect.poll(() => said(dana, '/requests?show=mine'), { timeout: 5000 }).not.toContain(LATE);
		expect(await said(dana, '/title/movie-504')).toContain('Not shared with you');
	} finally {
		LIBRARY['3'].items.pop();
	}
});
