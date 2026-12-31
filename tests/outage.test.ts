import { Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, plays, seerrState, startStandIns } from './stand-ins.ts';

/** TMDB does not answer, so Seerr says 500 for every title and list, and no language is known yet. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let asked: string[] = [];
const emit = Server.prototype.emit;

beforeAll(async () => {
	Server.prototype.emit = function (this: Server, name: string, ...rest: unknown[]) {
		const [req, res] = rest as [IncomingMessage, ServerResponse];
		if (name === 'request' && /^\/api\/v1\/(movie|tv|discover)\b/.test(req.url!) && req.headers['x-api-key'] === KEYS.seerr) {
			asked.push(req.url!);
			return void res.writeHead(500, { 'content-type': 'application/json' }).end('{"message":"Unable to retrieve"}') as never;
		}
		return emit.call(this, name, ...rest) as never;
	} as typeof emit;
	s = await startStandIns();
	seerrState.requests = [];
	plays.history = ['101', '102', '103', '104'].map((k, i) => ({ user_id: 5, media_type: 'movie', title: k, full_title: k, rating_key: k, days: i + 1, percent_complete: 99 })) as typeof plays.history;
	app = await new App({ PLEX_TV_URL: s.tv }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	await v.post('/manage?/save', { id: 'tautulli', url: s.tautulli, key: KEYS.tautulli });
}, 60_000);
afterAll(async () => {
	Server.prototype.emit = emit;
	await app?.stop();
	s?.close();
});

it('does not ask again for each look at Home while TMDB is down', async () => {
	control.person = PEOPLE.friend;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	await v.go('/');
	await new Promise((r) => setTimeout(r, 1500));
	asked = [];
	for (let i = 0; i < 10; i++) await v.go('/');
	expect(asked).toEqual([]);
	// Somebody else has to wait as well.
	control.person = PEOPLE.admin;
	const other = new Visitor(app.url);
	await other.go('/auth/login?with=authentik');
	for (let i = 0; i < 5; i++) expect((await other.go('/')).status).toBe(200);
	await new Promise((r) => setTimeout(r, 1500));
	expect(asked.length).toBeLessThanOrEqual(2);
});
