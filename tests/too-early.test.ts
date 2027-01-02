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

it('isn’t ready with two episodes of a season in Plex, when Sonarr has all of them', async () => {
	// Plex has two episodes of season 2 of Kitchen Rivals.
	seerrState.requests.push({ id: 1501, type: 'tv', status: 5, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), requestedBy: seerrState.users[1], seasons: [{ seasonNumber: 2, status: 5 }], media: { id: 1501, tmdbId: 9201, mediaType: 'tv', status: 5, seasons: [{ seasonNumber: 2, status: 5 }], downloadStatus: [] } } as never);
	await again();
	await new Promise((r) => setTimeout(r, 2500));
	expect(pushed()).toEqual([]);
	// An empty list from Seerr doesn't start the wait anew.
	const all = seerrState.requests;
	seerrState.requests = [];
	await again();
	await new Promise((r) => setTimeout(r, 1000));
	expect(sql('SELECT * FROM landing').length).toBe(1);
	seerrState.requests = all;
	// Its file is gone again. If it comes back, the wait starts anew.
	expect(sql('SELECT * FROM landing').length).toBe(1);
	Object.assign(seerrState.requests.at(-1)!, { status: 2 }).media.status = 3;
	seerrState.requests.at(-1)!.media.seasons[0].status = 3;
	await again();
	await expect.poll(() => sql('SELECT * FROM landing').length, { timeout: 4000 }).toBe(0);
	await heard();
});
it('doesn’t say Saved to local login, which has no Home of its own', async () => {
	expect((await owner.post('/settings/home?/order', { order: 'week,genres' })).status).toBe(400);
	expect(await said(owner, '/settings/home')).toContain('Sign in as yourself to arrange your Home.');
	expect((await dana.post('/settings/home?/order', { order: 'week,genres' })).html).toContain('Saved.');
});
