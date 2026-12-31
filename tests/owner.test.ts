import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, startStandIns, type Persona } from './stand-ins.ts';

const SECOND: Persona = { sub: 'u-second', name: 'Robin Second', email: 'robin@example.com', groups: ['arrhouse-admins'] };
const PAGES = { people: '/manage/people', apps: '/manage/apps', connections: '/manage', 'sign-in': '/manage/sign-in', appearance: '/manage/appearance' };

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
const as = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	expect((await v.go('/')).status).toBe(200);
	return v;
};
/** The parts of the site someone gets into, and the ones Settings shows them. The two have to be the same. */
const parts = async (v: Visitor) => {
	const { html } = await v.go('/settings');
	const open = [];
	for (const [part, path] of Object.entries(PAGES)) {
		const { status } = await v.go(path);
		expect([200, 403]).toContain(status);
		expect(html.includes(`href="${path}"`), path).toBe(status === 200);
		if (status === 200) open.push(part);
	}
	return open.join(' ');
};
const restart = async (env: Record<string, string>) => {
	await app.stop();
	await app.start(env);
};
const ALL = Object.keys(PAGES).join(' ');

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
});
afterAll(async () => {
	await app.stop();
	services.close();
});

it('lets every admin manage the site while there is no owner', async () => {
	await restart({});
	const second = await as(SECOND);
	expect(await parts(second)).toBe(ALL);
	expect((await second.go('/settings')).html).toContain('Every admin can change the site’s settings');
	expect(await parts(await as(PEOPLE.friend))).toBe('');

	// Nor does a name that fits nobody yet, or somebody who is no admin, lock anyone out.
	for (const OWNER of ['nobody@example.com', PEOPLE.friend.email]) {
		await restart({ OWNER });
		await as(PEOPLE.friend);
		expect(await parts(second)).toBe(ALL);
		expect((await second.go('/settings')).html).toContain('no admin has signed in with that email address yet');
	}
});

it('keeps the site’s settings to the owner, who gives parts of them to others', async () => {
	await restart({ OWNER: ' Alex@Example.com ' });
	const second = await as(SECOND);
	const friend = await as(PEOPLE.friend);
	expect(await parts(second)).toBe(ALL);
	const owner = await as(PEOPLE.admin);
	expect(await parts(owner)).toBe(ALL);
	expect((await owner.go('/settings')).html).toContain('(owner)');
	expect(await parts(second)).toBe('');
	// The everyday tools stay with every admin.
	expect((await second.go('/activity')).status).toBe(200);
	expect((await second.go('/streams')).status).toBe(200);
	for (const path of ['/%6danage', '/auth/plex', '/auth/plex/back']) expect((await second.go(path)).status, path).toBe(403);
	for (const [path, fields] of Object.entries<Record<string, string>>({ '/manage/appearance?/save': { name: 'Mine' }, '/manage/people': { id: 'everyone' }, '/manage/apps?/save': { id: '0', name: 'X', url: 'https://x.example.com', who: 'everyone' }, '/manage?/remove': { id: 'plex' }, '/manage/sign-in?/save': { 'groups-admin': 'arrhouse-users' } }))
		expect((await second.post(path, fields)).status, path).toBe(403);

	const give = (v: Visitor, id: string, part: string[]) => v.post('/manage/people', { id, giving: '1', part });
	expect((await give(owner, PEOPLE.friend.sub, ['apps', 'nonsense'])).html).toContain('Manages App list');
	expect((await owner.go('/manage/changes')).html).toContain('Let Dana Friend manage App list');
	expect(await parts(friend)).toBe('apps');
	expect((await friend.go('/activity')).status).toBe(403);
	expect((await friend.post('/manage/apps?/save', { id: '0', name: 'Added by Dana', url: 'https://x.example.com', who: 'everyone' })).html).toContain('Added by Dana');
	// Saving the rest of someone's form without that part of it changes nothing about it.
	await owner.post('/manage/people', { id: PEOPLE.friend.sub, rules: 'same' });
	expect(await parts(friend)).toBe('apps');
	await give(owner, PEOPLE.friend.sub, []);
	expect(await parts(friend)).toBe('');
});

it('lets nobody use a part to get more, or to touch the owner', async () => {
	const owner = await as(PEOPLE.admin);
	const second = await as(SECOND);
	const friend = await as(PEOPLE.friend);
	const family = await as(PEOPLE.family);
	const give = (v: Visitor, id: string, part: string[]) => v.post('/manage/people', { id, giving: '1', part });
	await give(owner, SECOND.sub, ['people', 'sign-in']);
	await give(owner, PEOPLE.friend.sub, ['people', 'sign-in']);

	for (const v of [second, friend]) {
		expect((await v.go(`/manage/people?who=${PEOPLE.admin.sub}`)).html).toContain('Only the owner can change this account.');
		expect((await v.go(`/manage/people?who=${PEOPLE.family.sub}`)).html).not.toContain('name="giving"');
		expect((await v.go('/manage/changes')).status).toBe(200);
		for (const id of [SECOND.sub, PEOPLE.friend.sub, PEOPLE.family.sub, PEOPLE.admin.sub]) expect((await give(v, id, ['connections'])).status).toBe(403);
		expect((await v.post('/manage/people', { id: PEOPLE.admin.sub })).status).toBe(403);
	}
	const open = { apps: 'on', movies: 'auto', shows: 'auto' };
	expect((await friend.post('/manage/people', { id: PEOPLE.friend.sub, rules: 'own', ...open })).status).toBe(403);
	expect((await friend.post('/manage/people', { id: 'everyone', ...open })).status).toBe(403);
	expect((await friend.post('/manage/people', { id: PEOPLE.family.sub, rules: 'own', ...open })).status).toBe(200);
	expect((await second.post('/manage/people', { id: 'everyone', ...open })).status).toBe(200);

	// Where sign-ins come from, and who is an admin, stays with the owner, whatever is sent.
	expect((await friend.go('/manage/sign-in?edit=authentik')).html).not.toMatch(/name="(issuer|clientId|secret|groups-admin)"/);
	expect((await friend.post('/manage/sign-in?/save', { 'groups-viewer': 'arrhouse-users', 'groups-family': 'arrhouse-family, arrhouse-users' })).status).toBe(400);
	expect((await friend.post('/manage/sign-in?/save', { issuer: 'https://evil.example.com/', clientId: 'evil', 'groups-viewer': 'arrhouse-users, More', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-users' })).status).toBe(200);
	const { html } = await owner.go('/manage/sign-in?edit=authentik');
	expect(html).toContain('value="arrhouse-admins"');
	expect(html).toContain('value="arrhouse-users, More"');
	expect(html).not.toContain('evil');
	expect(await parts(family)).toBe('');
	await give(owner, PEOPLE.friend.sub, []);
	await give(owner, SECOND.sub, []);
});

it('sends the Plex token to no address that someone else than the owner typed', async () => {
	const got: string[] = [];
	const fake = createServer((req, res) => {
		req.on('data', (d) => got.push(String(d))).on('end', () => res.writeHead(200, { 'content-type': 'application/json' }).end('{"version":"3","commitTag":"x"}'));
	});
	await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done));
	const url = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
	const owner = await as(PEOPLE.admin);
	const second = await as(SECOND);
	await owner.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	await owner.post('/manage/people', { id: SECOND.sub, giving: '1', part: ['connections'] });
	expect((await second.go('/manage/people/libraries')).status).toBe(403);
	expect((await second.post('/manage?/fill', { url })).html).toContain('Only the owner of this site can connect it with the Plex sign-in');
	for (const action of ['test', 'save']) await second.post(`/manage?/${action}`, { id: 'plex', url });
	fake.close();
	expect(got.join()).not.toContain(KEYS.plex);
	// With Seerr's own key saved, no Plex token is needed.
	await second.post('/manage?/save', { id: 'seerr', url: services.seerr, key: KEYS.seerr });
	expect((await second.post('/manage?/fill', { url: services.seerr })).html).toContain('Seerr is connected.');
	await owner.post('/manage/people', { id: SECOND.sub, giving: '1' });
});

it('remembers the owner’s account, not only the address', async () => {
	const twin = await as({ ...SECOND, sub: 'u-twin', email: PEOPLE.admin.email });
	expect(await parts(twin)).toBe('');
	// The owner stays one when the groups change.
	expect(await parts(await as({ ...PEOPLE.admin, groups: [] }))).toBe(ALL);
	// The emergency sign-in still has everything.
	await restart({ OWNER: PEOPLE.admin.email, LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	expect(await parts(local)).toBe(ALL);
	// Another address is another owner, right away when that person is known.
	await restart({ OWNER: SECOND.email });
	expect(await parts(await as(PEOPLE.admin))).toBe('');
	expect(await parts(await as(SECOND))).toBe(ALL);
	await restart({});
	expect(await parts(await as(PEOPLE.admin))).toBe(ALL);
});
