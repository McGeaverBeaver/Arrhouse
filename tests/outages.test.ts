import { createECDH, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request as ask, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, startStandIns, type Persona } from './stand-ins.ts';

/** Bugs from a second look at the whole app, each with what should happen. */
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
const closers: (() => void)[] = [];
const as = async (p: Persona) => { control.person = p; const v = new Visitor(app.url); await v.go('/'); return v; };
/** Passes everything on as it is, unless `held` says that the service should take it and never answer, or fail. */
async function front(to: string, held: (req: IncomingMessage) => 'hang' | 'fail' | false) {
	const target = new URL(to);
	const s = createServer((req, res) => {
		const what = held(req);
		if (what === 'hang') return;
		if (what === 'fail') return void res.writeHead(502).end();
		req.pipe(ask({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode!, r.headers); r.pipe(res); }));
	});
	await new Promise<void>((d) => s.listen(0, '127.0.0.1', d));
	closers.push(() => (s.closeAllConnections(), s.close()));
	return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}
const sql = (q: string) => { const d = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 }); try { return d.prepare(q).all() as Record<string, unknown>[]; } finally { d.close(); } };
const timed = async (work: () => Promise<unknown>) => { const t = Date.now(); await work(); return Date.now() - t; };
const until = async (c: () => boolean | Promise<boolean>) => { for (let i = 0; i < 60; i++) { if (await c()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('too long\n' + app.log); };
const old = (minutes: number, who: string) => sql(`UPDATE sessions SET checked_at = ${Date.now() - minutes * 60_000} WHERE user_id = '${who}'`);
let [seerrHangs, oidcHangs, userinfoFails] = [false, false, false];
let pushFile = '';
const pushed = () => (existsSync(pushFile) ? readFileSync(pushFile, 'utf8').split('\n').filter(Boolean).map((l) => (JSON.parse(l) as { path: string }).path) : []);
const phone = createECDH('prime256v1');
phone.generateKeys();
const subscribe = (v: Visitor, name: string) => v.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: phone.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } }) });

beforeAll(async () => {
	services = await startStandIns();
	const seerr = await front(services.seerr, () => seerrHangs && 'hang');
	const oidc = await front(services.oidc, (r) => (oidcHangs ? 'hang' : userinfoFails && r.url!.startsWith('/userinfo') ? 'fail' : false));
	app = new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr, OWNER: 'alex@example.com', NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` });
	pushFile = join(app.config, 'pushed.txt');
	app.env.PUSH_FILE = pushFile;
	await app.start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-viewer': 'arrhouse-users', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-admins' });
	for (const [id, url] of Object.entries({ plex: services.plex, sonarr: services.sonarr, radarr: services.radarr, seerr })) expect((await local.post('/manage?/save', { id, url, key: KEYS[id as 'plex'] })).html).toContain('Saved. Connected');
	owner = await as(PEOPLE.admin);
	await until(async () => (await owner.go('/')).html.includes('The Long Tide'));
}, 60_000);
afterAll(async () => { await app.stop(); services.close(); closers.forEach((c) => c()); });

it('J: Home opens quickly while Seerr takes calls and never answers', async () => {
	const dana = await as(PEOPLE.friend);
	await app.stop();
	seerrHangs = true;
	await app.start();
	const times = [];
	for (const page of ['/', '/', '/title/101']) times.push(await timed(() => dana.go(page)));
	seerrHangs = false;
	expect(Math.max(...times.slice(1))).toBeLessThan(3000);
}, 120_000);
it('K: pages open quickly while authentik takes calls and never answers', async () => {
	const dana = await as(PEOPLE.friend);
	old(16, 'u-friend');
	oidcHangs = true;
	const times = [];
	for (const page of ['/', '/apps', '/img/101/poster']) times.push(await timed(() => dana.go(page)));
	oidcHangs = false;
	expect(Math.max(...times.slice(1))).toBeLessThan(3000);
}, 60_000);
it('L: a short hiccup of authentik does not sign someone out', async () => {
	const dana = await as(PEOPLE.friend);
	control.person = PEOPLE.stranger;
	old(16, 'u-friend');
	userinfoFails = true;
	const during = await dana.go('/');
	userinfoFails = false;
	const after = await dana.go('/apps');
	expect(after.url).toBe('/apps');
}, 30_000);
it('M: a phone gets no more notifications after signing out on it', async () => {
	const [laptop, shared] = [await as(PEOPLE.friend), await as(PEOPLE.friend)];
	await subscribe(shared, 'shared-phone');
	await shared.post('/auth/logout', {});
	await laptop.post('/title/201?/report', { what: 'play' });
	const id = String(sql('SELECT MAX(id) AS id FROM reports')[0].id);
	writeFileSync(pushFile, '');
	await owner.post('/activity?/report', { id, do: 'fixed' });
	await new Promise((r) => setTimeout(r, 1000));
	expect(pushed()).toEqual([]);
}, 30_000);
it('N: someone whose account was switched off gets no more notifications', async () => {
	const second: Persona = { sub: 'u-second', name: 'Robin Second', email: 'robin@example.com', groups: ['arrhouse-admins'] };
	const robin = await as(second);
	await subscribe(robin, 'robin');
	control.disabled.add('u-second');
	// Three weeks later, and never opened the site again.
	old(60 * 24 * 21, 'u-second');
	const dana = await as(PEOPLE.friend);
	writeFileSync(pushFile, '');
	await dana.post('/title/202?/report', { what: 'sound' });
	await new Promise((r) => setTimeout(r, 1000));
	expect(pushed()).not.toContain('/fcm/send/robin');
}, 30_000);
it('O: people keep their library when plex.tv is down after a restart', async () => {
	const dana = await as(PEOPLE.friend);
	expect((await dana.go('/')).html).toContain('The Long Tide');
	await app.stop();
	control.down.tv = true;
	await app.start();
	const { html } = await dana.go('/');
	const title = await dana.go('/title/101');
	control.down.tv = false;
	expect(title.status).toBe(200);
	expect(html).not.toContain('couldn’t find your Plex account');
}, 30_000);
it('goes on with the notifications of a phone after signing in again there, but only for the same person', async () => {
	const phoneOf = (v: Visitor) => v.go('/push', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/again' }) });
	// Each title can be reported once.
	const titles = ['102', '103', '104'];
	const report = async () => {
		await (await as(PEOPLE.friend)).post(`/title/${titles.pop()}?/report`, { what: 'sound' });
		await new Promise((r) => setTimeout(r, 600));
		return pushed().filter((p) => p.endsWith('/again')).length;
	};
	const lee: Persona = { sub: 'u-lee', name: 'Lee Admin', email: 'lee@example.com', groups: ['arrhouse-admins'] };
	const first = await as(lee);
	// The browser needs the key of this site before it can subscribe.
	await first.go('/push');
	await subscribe(first, 'again');
	writeFileSync(pushFile, '');
	expect(await report()).toBe(1);
	// The sign-in ended by itself, so nothing is sent until Lee is back.
	sql("DELETE FROM sessions WHERE user_id = 'u-lee'");
	expect(await report()).toBe(1);
	expect((await phoneOf(await as(PEOPLE.family))).html).toBe('{"on":false}');
	expect((await phoneOf(await as(lee))).html).toBe('{"on":true}');
	expect(await report()).toBe(2);
}, 30_000);
