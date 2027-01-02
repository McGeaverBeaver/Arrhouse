import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns } from './stand-ins.ts';

/** Whoever signs in for the first time gets an account in Seerr by themselves. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let boss: Visitor;
const DANA = { id: '5', name: 'dana', email: 'dana@example.com' };
const sql = (query: string) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return db.prepare(query).all() as Record<string, string | number>[];
	} finally {
		db.close();
	}
};
const as = async (person: (typeof PEOPLE)[keyof typeof PEOPLE]) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const everyone = (extra: Record<string, string | string[]>) => boss.post('/manage/people', { id: 'everyone', apps: 'on', movies: 'seerr', shows: 'seerr', days: '30', ...extra });
const restart = async () => {
	await app.stop();
	await app.start();
};

beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	const v = new Visitor(app.url);
	await v.post('/auth/local', { code: app.code() });
	await v.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await v.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
	await v.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	boss = await as(PEOPLE.admin);
}, 60_000);
beforeEach(async () => {
	resetSeerr();
	control.down.seerr = false;
	seerrState.users = seerrState.users.filter((u) => u.id !== 2);
	Object.assign(seerrState, { friends: [DANA], imports: [] });
	sql("UPDATE users SET seerr_made = 0, rules = '', last_seen = 0");
	await restart();
	boss = await as(PEOPLE.admin);
	seerrState.imports = [];
}, 30_000);
afterAll(async () => {
	Object.assign(seerrState, { friends: [], imports: [] });
	resetSeerr();
	await app?.stop();
	s?.close();
});

it('makes one at the first sign-in, and the person can request right away', async () => {
	const dana = await as(PEOPLE.friend);
	// Only this person, by the number of their own Plex account.
	expect(seerrState.imports).toEqual(['5']);
	expect((await dana.go('/title/movie-501')).html).not.toContain('Requests aren’t set up');
	expect((await dana.post('/title/movie-501?/request', { title: 'movie-501' })).html).toContain('Requested');
	expect(seerrState.requests.at(-1)!.requestedBy.email).toBe('dana@example.com');
	for (let i = 0; i < 3; i++) await dana.go('/');
	expect(seerrState.imports).toHaveLength(1);
	expect((await boss.go('/manage/changes')).html).toContain('Got an account in Seerr');
});

it('doesn’t bring back an account that an admin deleted in Seerr', async () => {
	const dana = await as(PEOPLE.friend);
	expect(seerrState.imports).toHaveLength(1);
	seerrState.users = seerrState.users.filter((u) => u.email !== DANA.email);
	await restart();
	await dana.go('/');
	expect(seerrState.imports).toHaveLength(1);
});

it('tries again when Seerr was away, and leaves everyone alone who has one', async () => {
	control.down.seerr = true;
	const dana = await as(PEOPLE.friend);
	expect(seerrState.imports).toEqual([]);
	control.down.seerr = false;
	await restart();
	await Promise.all([dana.go('/'), dana.go('/'), dana.go('/browse/popular')]);
	expect(seerrState.imports).toEqual(['5']);
	await as(PEOPLE.family);
	expect(seerrState.imports).toEqual(['5']);
});

it('asks once in a while only for somebody whom Seerr can’t find', async () => {
	seerrState.friends = [];
	const dana = await as(PEOPLE.friend);
	for (let i = 0; i < 4; i++) await dana.go('/');
	expect(seerrState.imports).toEqual(['5']);
	expect((await dana.go('/title/movie-501')).html).toContain('Requests aren’t set up');
});

it('gives one to whoever was here lately, without waiting for them', async () => {
	seerrState.friends = [];
	await as(PEOPLE.friend);
	seerrState.friends = [DANA];
	await restart();
	await expect.poll(() => seerrState.users.some((u) => u.email === DANA.email), { timeout: 8000 }).toBe(true);
});

it('makes none for people who can’t request anyway, or when it is turned off', async () => {
	await everyone({ movies: 'no', shows: 'no' });
	await as(PEOPLE.friend);
	expect(seerrState.imports).toEqual([]);
	expect((await everyone({ accounts: '0' })).status).toBe(200);
	expect(sql("SELECT value FROM settings WHERE name = 'seerr_accounts'")).toEqual([{ value: 'off' }]);
	await as(PEOPLE.friend);
	expect(seerrState.imports).toEqual([]);
	await everyone({ accounts: ['0', '1'] });
	await as(PEOPLE.friend);
	expect(seerrState.imports).toEqual(['5']);
});

it('puts the limits from here on a new account at once', async () => {
	await everyone({ movies: 'ask', shows: 'ask' });
	await as(PEOPLE.friend);
	expect(seerrState.imports).toEqual(['5']);
	const made = seerrState.users.find((u) => u.email === DANA.email)!;
	expect(made.permissions & (128 | 256 | 512)).toBe(0);
	await everyone({});
});

it('knows somebody by the number of their account when everything else differs', async () => {
	seerrState.users.push({ id: 9, email: 'old@example.com', plexUsername: 'old', displayName: 'Old', permissions: 32, left: 5, plexId: 5 } as never);
	const dana = await as(PEOPLE.friend);
	expect(seerrState.imports).toEqual([]);
	await dana.post('/title/movie-501?/request', { title: 'movie-501' });
	expect(seerrState.requests.at(-1)!.requestedBy.id).toBe(9);
});
