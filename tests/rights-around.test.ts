import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { arrShelf, show } from './arr-shelf.ts';
import { control, plexSignIn, KEYS, PEOPLE, resetSeerr, resetShelf, resetWork, startStandIns, type Persona } from './stand-ins.ts';

/** Ways around the rights of a role that an independent check found. */
const CREW: Persona = { sub: 'u-crew', name: 'Kim Crew', email: 'kim@example.com', groups: ['crew'] };
const SECOND: Persona = { sub: 'u-second', name: 'Robin Second', email: 'robin@example.com', groups: ['arrhouse-admins'] };
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let [owner, second, crew, friend]: Visitor[] = [];
let role = '';

const as = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const sql = (query: string, ...values: (string | number)[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return db.prepare(query).all(...values) as Record<string, string>[];
	} finally {
		db.close();
	}
};
const at = '/manage/people/roles?/';
const saveRole = (rights: string[], v = owner, id = role, name = 'Media manager') => v.post(`${at}save`, { id, name, rights: '1', right: rights });
const saved = () => JSON.parse(sql("SELECT value FROM settings WHERE name = 'roles'")[0].value) as { id: string; name: string; rights?: string[] }[];

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, PLEX_APP_URL: services.tv, TMDB_IMAGE_URL: services.seerr, OWNER: PEOPLE.admin.email, PUSH_FILE: 'x', NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr', 'sonarr', 'radarr', 'sabnzbd', 'opendvr', 'prunerrxt'] as const) await local.post('/manage?/save', { id, url: services[id], key: KEYS[id] });
	await local.post('/manage/sign-in?/ways', { way: 'server', on: '1' });
	await app.stop();
	await app.start({ PUSH_FILE: join(app.config, 'pushed.txt') });
	owner = await as(PEOPLE.admin);
	expect((await saveRole([], owner, '')).html).toContain('Added Media manager.');
	role = saved().find((r) => r.name === 'Media manager')!.id;
	await owner.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', 'groups-admin': 'arrhouse-admins', 'groups-viewer': 'arrhouse-users', [`groups-${role}`]: 'crew' });
	[second, crew, friend] = [await as(SECOND), await as(CREW), await as(PEOPLE.friend)];
	// The media server doesn't know them by this address.
	expect((await owner.post('/manage/people', { id: 'u-crew', account: 'dana@example.com' })).status).toBe(200);
}, 60_000);
afterAll(async () => {
	await app.stop();
	services.close();
});
beforeEach(() => {
	resetWork();
	resetShelf();
	resetSeerr();
});

const plex = async (v: Visitor, more = '') => {
	plexSignIn.person = { id: 5, name: 'dana', email: 'dana@example.com' };
	await v.go(`/auth/login?with=plex${more}`);
	await v.go('/auth/with-plex');
	return v;
};

it('an admin whom the owner took the Library from doesn’t get it back by connecting Plex', async () => {
	await saveRole(['movies'], owner, 'family', 'Family');
	await owner.post('/manage/people', { id: 'u-second', giving: '1', givingLibrary: '1' });
	expect((await second.go('/library')).status).toBe(403);
	// Joining gives the Plex sign-in the role Family by itself.
	await plex(second, '&join&next=/settings/account');
	const withPlex = await plex(new Visitor(app.url));
	expect((await withPlex.go('/library')).status).toBe(403);
	expect((await withPlex.go('/manage/title/radarr-31')).status).toBe(403);
});

it('somebody who manages Sign-in without any rights can’t give others rights by emptying the groups of a later role', async () => {
	await saveRole(['movies', 'requests']);
	await saveRole([], owner, '', 'Guests');
	const guests = saved().find((r) => r.name === 'Guests')!.id;
	await owner.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', [`groups-${guests}`]: 'guests' });
	const lee: Persona = { sub: 'u-lee', name: 'Lee', email: 'lee@example.com', groups: ['crew', 'guests'] };
	expect((await (await as(lee)).go('/library')).status).toBe(403);
	await owner.post('/manage/people', { id: 'u-friend', giving: '1', part: ['sign-in'] });
	expect((await friend.post('/manage/sign-in?/save', { [`groups-${guests}`]: '' })).html).toContain('Only the owner can take groups away from Guests');
	// Giving that role to more people is fine.
	expect((await friend.post('/manage/sign-in?/save', { [`groups-${guests}`]: 'guests, visitors' })).html).toContain('Saved.');
	expect((await (await as(lee)).go('/library')).status).toBe(403);
});

it('a role with only Movies doesn’t get the posters of shows', async () => {
	const picture = await sharp({ create: { width: 334, height: 500, channels: 3, background: '#c04040' } }).jpeg().toBuffer();
	const shows = await arrShelf('tv', KEYS.sonarr, [show(801, 'Secret Show', 3, 3)], []);
	shows.picture = () => picture;
	try {
		expect((await owner.post('/manage?/save', { id: 'sonarr', url: shows.url, key: KEYS.sonarr })).status).toBe(200);
		await saveRole(['shows']);
		expect((await crew.go('/img/library/tv/801')).status).toBe(200);
		await saveRole(['movies']);
		expect((await crew.go('/library?kind=tv')).status).toBe(403);
		expect((await crew.go('/img/library/tv/801')).status).toBe(403);
	} finally {
		shows.close();
	}
});
