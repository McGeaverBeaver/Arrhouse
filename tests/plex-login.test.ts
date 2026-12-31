import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, PLEX_OWNER, plexSignIn, startStandIns, type Persona, type PlexPersona } from './stand-ins.ts';

const DANA: PlexPersona = { id: 5, name: 'dana', email: 'dana@example.com' };
const SAM: PlexPersona = { id: 6, name: 'sam&co', email: 'sam.plex@example.com' };

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let admin: Visitor;

const sql = (query: string, ...values: (string | number)[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return db.prepare(query).all(...values) as Record<string, string | number>[];
	} finally {
		db.close();
	}
};
const account = (id: string) => sql('SELECT * FROM users WHERE id = ?', id)[0];
const viaAuthentik = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	expect((await v.go('/settings')).html).toContain(person.name);
	return v;
};
/** Goes to Plex as this person, or as someone who turns back there, and returns. */
const plex = async (v: Visitor, person: PlexPersona | null, query = '') => {
	plexSignIn.person = person;
	await v.go(`/auth/login?with=plex${query}`);
	expect(v.hops.at(-1)).toContain(`${services.tv}/auth`);
	return v.go('/auth/with-plex');
};
const viaPlex = async (person: PlexPersona) => {
	const v = new Visitor(app.url);
	const page = await plex(v, person);
	return { v, page };
};
const isIn = async (v: Visitor) => (await v.go('/settings')).url === '/settings';
const later = (id: string, minutes = 16) => sql('UPDATE sessions SET checked_at = ? WHERE user_id = ?', Date.now() - minutes * 60_000, id);
const ways = (v: Visitor, way: string, on: boolean) => v.post('/manage/sign-in?/ways', { way, on: on ? '1' : '0' });
const restart = async (env: Record<string, string> = {}) => {
	await app.stop();
	await app.start({ OWNER: PEOPLE.admin.email, ...env });
};

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, PLEX_APP_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	expect((await ways(local, 'server', true)).html).toContain('Plex didn’t say who your server is shared with');
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await local.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	await restart();
	admin = await viaAuthentik(PEOPLE.admin);
});
afterAll(async () => {
	await app.stop();
	services.close();
});
beforeEach(() => {
	plexSignIn.removed.clear();
	control.down.tv = false;
});

it('changes nothing about signing in until Plex is turned on', async () => {
	const v = new Visitor(app.url);
	expect((await v.go('/auth/login?with=plex')).url).toBe('/auth/setup');
	expect((await v.go('/auth/choose')).url).not.toContain('/auth/choose');
	expect((await admin.go('/settings')).html).not.toContain('/settings/account');
	expect((await ways(admin, 'authentik', false)).html).toContain('This is the only way to sign in');
	expect((await ways(admin, 'server', true)).html).toContain('People can sign in with Plex now.');

	const page = await new Visitor(app.url).go('/title/x?a=1');
	expect(page.url).toMatch(/^\/auth\/choose/);
	expect(page.html).toContain('Continue with Plex');
	expect(page.html).toContain('with=authentik&amp;next=%2Ftitle%2Fx%3Fa%3D1');
});

it('lets in people the server is shared with, as viewers, and nobody else', async () => {
	const { v, page } = await viaPlex(SAM);
	expect(page.status).toBe(200);
	expect(page.url).toBe('/');
	expect(account('plex:6')).toMatchObject({ role: 'viewer', plex_role: 'viewer', plex_id: '6' });
	expect((await v.go('/manage/people')).status).toBe(403);
	// Their own library, found by their Plex account and not by an address: only shows are shared with Sam.
	expect((await v.go('/search?q=kitchen')).html).toContain('Kitchen Rivals');
	expect((await v.go('/search?q=long+tide')).html).not.toContain('/title/101');

	const { v: other, page: refused } = await viaPlex({ id: 99, name: 'Mallory', email: SAM.email });
	expect(refused.html).toContain('This Plex account can’t open this site');
	expect(await isIn(other)).toBe(false);
	expect(account('plex:99')).toBeUndefined();
	const { page: back } = await viaPlex(null as never);
	expect(back.html).toContain('You didn’t finish signing in with Plex');
	// Without the first half there is no second.
	expect((await new Visitor(app.url).go('/auth/with-plex')).html).toContain('took too long');
	// Nobody's Plex token is kept anywhere.
	expect(JSON.stringify([sql('SELECT * FROM users'), sql('SELECT * FROM sessions'), sql('SELECT * FROM settings')])).not.toContain('person-');
});

it('gives the owner of the server everything in it, but not the site', async () => {
	const { v, page } = await viaPlex(PLEX_OWNER);
	expect(page.url).toBe('/');
	expect((await v.go('/search?q=long+tide')).html).toContain('The Long Tide');
	expect((await v.go('/manage/people')).status).toBe(403);
});

it('signs people out who lose the server, and keeps them while Plex is down', async () => {
	const { v } = await viaPlex(SAM);
	control.down.tv = true;
	later('plex:6');
	await restart();
	expect(await isIn(v)).toBe(true);
	expect((await viaPlex(DANA).catch(() => null))?.page.url ?? '/auth/problem').toBe('/auth/problem');
	later('plex:6', 76);
	expect(await isIn(v)).toBe(false);
	control.down.tv = false;
	await restart();
	later('plex:6');
	expect(await isIn(v)).toBe(true);

	plexSignIn.removed.add(6);
	await restart();
	expect(await isIn(v)).toBe(true);
	later('plex:6');
	expect(await isIn(v)).toBe(false);
	expect((await viaPlex(SAM)).page.html).toContain('can’t open this site');
});

it('never gives someone an account because of an email address', async () => {
	await viaAuthentik(PEOPLE.friend);
	// Someone with access who typed Dana's address at Plex.
	const { v, page } = await viaPlex({ ...SAM, id: 6, email: PEOPLE.friend.email });
	expect(page.url).toBe('/'); // Known by their number already, so there is nothing to ask.
	expect(sql("SELECT user_id FROM sessions WHERE kind = 'plex' AND user_id = 'u-friend'")).toHaveLength(0);
	expect((await v.go('/settings')).html).toContain('sam&amp;co');

	const { v: dana, page: asked } = await viaPlex(DANA);
	expect(asked.url).toBe('/auth/same');
	expect(await isIn(dana)).toBe(false);
	await dana.go('/auth/same');
	expect((await dana.post('/auth/same', {})).url).toBe('/');
	expect(account('plex:5')).toMatchObject({ role: 'viewer', plex_id: '5' });
	expect(account('u-friend').plex_id).toBe('');

	// An app for one person by address isn't for whoever says at Plex that it's theirs.
	await admin.post('/manage/apps?/save', { id: '0', name: 'Only Nell', url: 'https://n.example.com', who: 'some', emails: 'nell@example.com' });
	expect((await (await viaAuthentik({ sub: 'u-nell', name: 'Nell', email: 'nell@example.com', groups: ['arrhouse-users'] })).go('/apps')).html).toContain('Only Nell');
	plexSignIn.removed.delete(5);
	await plex(dana, { ...DANA, email: 'nell@example.com' }, '&fresh');
	expect((await dana.go('/apps')).html).not.toContain('Only Nell');
	// Nor is the owner whoever has the owner's address.
	await plex(dana, { ...DANA, email: PEOPLE.admin.email }, '&fresh');
	expect((await dana.go('/manage/people')).status).toBe(403);
});

it('joins two accounts once someone has signed in to both', async () => {
	const { v } = await viaPlex(DANA);
	sql("INSERT INTO reports (user_id, who, key, title, what, note, at) VALUES ('plex:5', 'dana', '101', 'The Long Tide', 'x', '', 1)");
	control.person = PEOPLE.friend;
	const done = await v.go('/auth/login?with=authentik&join&next=/settings/account');
	expect(done.html).toContain('You can sign in with');
	expect(account('plex:5')).toBeUndefined();
	expect(account('u-friend')).toMatchObject({ plex_id: '5', role: 'viewer', plex_role: 'viewer', name: PEOPLE.friend.name });
	expect(sql("SELECT user_id FROM reports WHERE key = '101'")[0].user_id).toBe('u-friend');

	const { v: again } = await viaPlex(DANA);
	expect((await again.go('/settings')).html).toContain(PEOPLE.friend.name);
	// Taking Plex away has to be done from the other side.
	expect((await again.post('/settings/account?/part', {})).status).toBe(400);

	// From the settings, the other way around. Being an admin doesn't come along.
	const family = await viaAuthentik(PEOPLE.family);
	expect((await plex(family, DANA, '&join')).html).toContain('can’t be connected');
	expect((await plex(family, SAM, '&join')).url).toBe('/settings/account');
	expect(account('u-family')).toMatchObject({ plex_id: '6', plex_role: 'family' });
	const { v: sam } = await viaPlex(SAM);
	expect((await sam.go('/settings')).html).toContain(PEOPLE.family.name);
	expect((await family.post('/settings/account?/part', {})).html).toContain('no longer connected');
	expect(await isIn(sam)).toBe(false);
	expect(await isIn(family)).toBe(true);
});

it('asks before a first visit whether it is someone already here', async () => {
	await viaAuthentik({ sub: 'u-sam2', name: 'Sam Plex', email: SAM.email, groups: ['arrhouse-users'] });
	const { v, page } = await viaPlex(SAM);
	expect(page.url).toBe('/auth/same');
	control.person = { sub: 'u-sam2', name: 'Sam Plex', email: SAM.email, groups: ['arrhouse-users'] };
	// Signing in without saying so joins nothing.
	await v.go('/auth/login?with=authentik&next=/settings/account');
	expect(account('u-sam2').plex_id).toBe('');
	const { v: yes } = await viaPlex(SAM);
	expect((await yes.go('/auth/login?with=authentik&join&next=/settings/account')).html).toContain('You can sign in with');
	expect(account('u-sam2').plex_id).toBe('6');
});

it('leaves who is an admin to the owner', async () => {
	const second: Persona = { sub: 'u-second', name: 'Robin Second', email: 'robin@example.com', groups: ['arrhouse-admins'] };
	const helper = await viaAuthentik(second);
	const { v } = await viaPlex(PLEX_OWNER);
	await admin.post('/manage/people', { id: 'u-second', giving: '1', part: ['people', 'sign-in'] });
	const role = (who: Visitor, serverRole: string, id = 'plex:1') => who.post('/manage/people', { id, serverRole });
	expect((await role(helper, 'admin')).status).toBe(403);
	expect((await role(helper, 'nonsense')).status).toBe(403);
	expect((await role(helper, 'family')).status).toBe(200);
	expect(account('plex:1')).toMatchObject({ role: 'family', plex_role: 'family' });
	expect((await role(admin, 'admin')).status).toBe(200);
	expect((await admin.go('/manage/changes')).html).toContain('Gave Plex Owner the role Admin');
	expect((await v.go('/activity')).status).toBe(200);
	expect((await v.go('/manage/sign-in')).status).toBe(403);
	// Removing Plex signs out whoever came in with it, so the question says that to them only.
	await admin.post('/manage/people', { id: 'plex:1', giving: '1', part: ['connections'] });
	for (const [who, warned] of [[v, true], [admin, false]] as const) {
		const { html } = await who.go('/manage?app=plex');
		expect(html).toContain('nobody can sign in with Plex');
		expect(html.includes('You’ll be signed out too')).toBe(warned);
	}
	expect((await role(helper, 'viewer')).status).toBe(403);
	expect((await ways(helper, 'server', false)).status).toBe(403);
	expect((await role(admin, 'viewer')).status).toBe(200);
	expect((await v.go('/activity')).status).toBe(403);
});

it('can’t be turned into a way to lock yourself out', async () => {
	expect((await ways(admin, 'authentik', false)).html).toContain('You’re signed in with authentik now');
	await plex(admin, { id: 1, name: 'Plex Owner', email: 'owner@example.com' }, '&join');
	expect(account('u-admin')).toMatchObject({ plex_id: '1', plex_role: 'family' });
	// The owner is the owner either way.
	const { v: owner } = await viaPlex(PLEX_OWNER);
	expect((await ways(owner, 'server', false)).html).toContain('You’re signed in with Plex now');
	expect((await ways(owner, 'authentik', false)).html).toContain('Signing in with authentik is off');
	expect(await isIn(admin)).toBe(false);
	expect((await new Visitor(app.url).go('/')).html).not.toContain('with=authentik');
	expect((await new Visitor(app.url).go('/auth/login?with=authentik')).url).toMatch(/^\/auth\/choose/);
	expect((await ways(owner, 'server', false)).html).toContain('This is the only way to sign in');
	expect((await ways(owner, 'authentik', true)).html).toContain('People can sign in with authentik now.');

	// Another server, or another owner of it, lets nobody in until Plex is turned on again.
	sql("UPDATE settings SET value = 'machine9 1' WHERE name = 'login_plex'");
	expect((await viaPlex(PLEX_OWNER)).page.html).toContain('isn’t working right now');
	expect((await owner.go('/manage/sign-in')).html).toContain('Plex was changed in Connections');
	admin = await viaAuthentik(PEOPLE.admin);
	expect((await ways(admin, 'server', false)).html).toContain('Signing in with Plex is off');
	expect(sql("SELECT 1 FROM sessions WHERE kind = 'plex'")).toHaveLength(0);
	control.person = PEOPLE.friend;
	expect((await new Visitor(app.url).go('/')).url).toBe('/');
});
