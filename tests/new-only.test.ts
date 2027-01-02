/** Accounts that were deleted, rows of what is new, and lists with a page that fails. */
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, shows } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns, world, worldTitle } from './stand-ins.ts';
let s: Awaited<ReturnType<typeof startStandIns>>; let app: App; let boss: Visitor;
const DANA = { id: '5', name: 'dana', email: 'dana@example.com' };
const S = { asked: [] as string[], hang: false, slowImport: 0, failPage: 0, answer: undefined as undefined | ((p: string, q: URLSearchParams) => object | undefined) };
const emit = Server.prototype.emit;
const as = async (p: any) => { control.person = p; const v = new Visitor(app.url); await v.go('/auth/login?with=authentik'); return v; };
const restart = async () => { await app.stop(); await app.start({ LOCAL_LOGIN: 'true' }); };
beforeAll(async () => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		if (name !== 'request' || req.headers['x-api-key'] !== KEYS.seerr) return emit.call(this, name, ...rest) as never;
		const url = new URL(req.url!, 'http://x'); const path = url.pathname.replace('/api/v1', '');
		S.asked.push(`${req.method} ${path}${url.search}`);
		if (S.hang) return true as never;
		if (S.failPage && path.startsWith('/discover/') && url.searchParams.get('page') === String(S.failPage)) return void res.writeHead(500).end('{}') as never;
		if (path.includes('import-from') && S.slowImport) return void setTimeout(() => emit.call(this, name, ...rest), S.slowImport) as never;
		const a = S.answer?.(path, url.searchParams);
		if (a) return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(a)) as never;
		return emit.call(this, name, ...rest) as never;
	} as typeof emit;
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	boss = await as(PEOPLE.admin);
}, 60_000);
beforeEach(async () => { resetSeerr(); Object.assign(S, { hang: false, slowImport: 0, failPage: 0, answer: undefined }); Object.assign(seerrState, { friends: [DANA], imports: [] }); world.titles.length = 0; await app.stop(); { const d = new DatabaseSync(join(app.config, 'home.db')); d.exec('UPDATE users SET seerr_made = 0'); d.close(); } await app.start({ LOCAL_LOGIN: 'true' }); S.asked = []; }, 30_000);
afterAll(async () => { Server.prototype.emit = emit; await app?.stop(); s?.close(); });

it('1. leaves an account deleted in Seerr alone, also one that Arrhouse didn’t make', async () => {
	const dana = await as(PEOPLE.friend); await dana.go('/');
	expect(seerrState.imports).toEqual([]);
	seerrState.users = seerrState.users.filter((u) => u.id !== 2);
	await restart(); await dana.go('/'); await dana.go('/');
	expect(seerrState.imports).toEqual([]);
}, 30_000);
it('2. doesn’t go through the same long lists again at every look at Home', async () => {
	for (let i = 0; i < 1000; i++) for (const [k, id] of [['movie', 9101], ['tv', 9201]] as const) world.titles.push(worldTitle(id, k, 'en'));
	const dana = await as(PEOPLE.friend);
	for (let i = 0; i < 10; i++) await dana.post('/browse/popular?/save', { name: `F${i}`, query: `kind=movie&where=not&votes=${i + 1}-1000` });
	const fav = [...new Set((await dana.go('/settings/home')).html.match(/name="order" value="([^"]*)"/g)!.join().match(/fav\d+/g) ?? [])];
	await dana.post('/settings/home?/order', { order: fav.map((f) => `${f}.mt`).join(','), for: 'me' });
	await dana.go('/'); await new Promise((r) => setTimeout(r, 4000));
	S.asked = [];
	await dana.go('/'); await new Promise((r) => setTimeout(r, 4000));
	// It was 840, the same as the first time.
	expect(S.asked.filter((x) => /\/discover\/(movies|tv)\?/.test(x)).length).toBeLessThan(50);
}, 60_000);
it('3. still has a next page when one of Seerr’s pages fails', async () => {
	for (let i = 0; i < 400; i++) world.titles.push(worldTitle(30_000 + i, 'movie', 'en'));
	const dana = await as(PEOPLE.friend);
	S.failPage = 2;
	expect((await dana.go('/browse/popular?kind=movie&where=not')).html).not.toContain('found:40');
}, 30_000);
it('4. survives any order in the address', async () => {
	expect((await (await as(PEOPLE.friend)).go('/search?q=har&sort=__proto__')).status).toBe(200);
});
