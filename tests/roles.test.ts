import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, plexSignIn, startStandIns, type Persona, type PlexPersona } from './stand-ins.ts';

/** Roles that admins make themselves, first on a site where Plex is the only way in, and then with authentik next to it. */
const DANA: PlexPersona = { id: 5, name: 'dana', email: 'dana@example.com' };
const SAM: PlexPersona = { id: 6, name: 'sam', email: 'sam.plex@example.com' };
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let boss: Visitor;
let dana: Visitor;
let sam: Visitor;

const sql = (query: string, ...values: (string | number)[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return db.prepare(query).all(...values) as Record<string, string>[];
	} finally {
		db.close();
	}
};
const plex = async (person: PlexPersona) => {
	const v = new Visitor(app.url);
	plexSignIn.person = person;
	await v.go('/auth/login?with=plex');
	await v.go('/auth/with-plex');
	return v;
};
const authentik = async (person: Persona) => {
	control.person = person;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
const sites: Record<string, string> = {};
const share = async (name: string, seen: string[] | 'everyone') => {
	const { status, html } = await boss.post('/manage/apps?/save', { id: sites[name] ?? '0', name, url: `https://${name.toLowerCase()}.example.com`, ...(seen === 'everyone' ? { who: seen } : { who: 'some', seen }) });
	expect(status, html).toBe(200);
	sites[name] = String(sql('SELECT id FROM tiles WHERE name = ?', name)[0].id);
};
const apps = async (v: Visitor) => {
	const { html } = await v.go('/apps');
	return Object.keys(sites).filter((name) => html.includes(`https://${name.toLowerCase()}.example.com`)).join(' ');
};
const give = (who: string, serverRole: string, by = boss) => by.post('/manage/people', { id: who, serverRole });
const roles = () => (JSON.parse(sql("SELECT value FROM settings WHERE name = 'roles'")[0]?.value || '[]') as { id: string; name: string; to?: string }[]);
const idOf = (name: string) => roles().find((r) => r.name === name)!.id;
const at = '/manage/people/roles?/';

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, PLEX_APP_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	boss = new Visitor(app.url);
	await boss.post('/auth/local', { code: app.code() });
	await boss.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	expect((await boss.post('/manage/sign-in?/ways', { way: 'server', on: '1' })).html).toContain('People can sign in with Plex now.');
	dana = await plex(DANA);
	sam = await plex(SAM);
});
afterAll(async () => {
	await app.stop();
	services.close();
});

it('has viewers, family and admins with only Plex to sign in', async () => {
	await share('Wiki', 'everyone');
	await share('Photos', ['role:family', 'role:admin']);
	await share('Router', ['role:admin']);
	expect([await apps(dana), await apps(sam)]).toEqual(['Wiki', 'Wiki']);
	expect((await give('plex:5', 'family')).status).toBe(200);
	expect([await apps(dana), await apps(sam)]).toEqual(['Wiki Photos', 'Wiki']);
	expect((await give('plex:6', 'admin')).status).toBe(200);
	expect(await apps(sam)).toBe('Wiki Photos Router');
	expect((await sam.go('/activity')).status).toBe(200);
	await give('plex:6', 'viewer');
	expect(await apps(sam)).toBe('Wiki');
	expect((await sam.go('/activity')).status).toBe(403);
	// Nothing about groups or addresses, which don't exist here.
	expect((await boss.go('/manage/apps?app=0')).html).not.toMatch(/name="(groups|emails)"/);
});

it('adds a role, and gives it apps and people', async () => {
	expect((await boss.post(`${at}save`, { id: '', name: '' })).status).toBe(400);
	expect((await boss.post(`${at}save`, { id: '', name: 'family' })).html).toContain('There already is a role called family.');
	expect((await boss.post(`${at}save`, { id: '', name: 'Kids' })).html).toContain('Added Kids.');
	const kids = idOf('Kids');
	await share('Games', [`role:${kids}`, 'id:plex:5']);
	expect((await give('plex:6', 'nonsense')).status).toBe(403);
	expect((await give('plex:6', kids)).status).toBe(200);
	expect([await apps(sam), await apps(dana), await apps(boss)]).toEqual(['Wiki Games', 'Wiki Photos Games', 'Wiki Photos Router']);
	expect((await boss.go('/manage/apps')).html).toContain('Only Kids, dana');
	// It is no more than that.
	for (const page of ['/activity', '/manage/people', '/manage/people/roles', '/manage', '/library']) expect((await sam.go(page)).status, page).toBe(403);
	expect((await sam.post(`${at}save`, { id: kids, name: 'Mine' })).status).toBe(403);

	expect((await boss.post(`${at}save`, { id: kids, name: 'Children' })).status).toBe(200);
	expect((await boss.post(`${at}save`, { id: 'admin', name: 'Parents' })).status).toBe(200);
	expect(await apps(sam)).toBe('Wiki Games');
	expect((await boss.go('/manage/people')).html).toMatch(/Children[\s\S]*Parents/);
	await boss.post(`${at}save`, { id: 'admin', name: 'Admin' });
});

it('removes a role without giving anybody more', async () => {
	const kids = idOf('Children');
	await share('Secret', ['role:family']);
	for (const [id, to] of [['admin', 'viewer'], ['viewer', 'family'], [kids, 'admin'], [kids, kids], [kids, 'gone'], ['gone', 'viewer']]) expect((await boss.post(`${at}remove`, { id, to })).status, `${id} ${to}`).toBe(400);
	expect((await boss.post(`${at}remove`, { id: kids, to: 'viewer' })).html).toContain('Removed Children.');
	expect(sql("SELECT role, plex_role FROM users WHERE id = 'plex:6'")[0]).toEqual({ role: 'viewer', plex_role: 'viewer' });
	// Without the app that only this role had, also for the others who are viewers.
	expect([await apps(sam), await apps(dana)]).toEqual(['Wiki', 'Wiki Photos Games Secret']);
	expect((await boss.go('/manage/changes')).html).toContain('Removed the role Children. Its people have the role Viewer now');
	expect((await give('plex:6', kids)).status).toBe(403);

	// Family can go as well. An app that only family had is seen by nobody then.
	await boss.post(`${at}save`, { id: '', name: 'Guests' });
	expect((await boss.post(`${at}remove`, { id: 'family', to: idOf('Guests') })).status).toBe(200);
	expect(await apps(dana)).toBe('Wiki Games');
	expect((await boss.go('/manage/apps')).html).toContain('Nobody');
	expect(await apps(boss)).toBe('Wiki Photos Router');
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	expect(await apps(dana)).toBe('Wiki Games');
	expect(roles().map((r) => r.name)).toEqual(['Viewer', 'Guests', 'Admin']);
});

it('goes by the groups of authentik, also after a role is gone', async () => {
	boss = new Visitor(app.url);
	await boss.post('/auth/local', { code: app.code() });
	for (const name of ['Kids', 'Friends']) await boss.post(`${at}save`, { id: '', name });
	const [kids, friends, guests] = [idOf('Kids'), idOf('Friends'), idOf('Guests')];
	const sso = { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-viewer': 'arrhouse-users', 'groups-admin': 'arrhouse-admins' };
	expect((await boss.post('/manage/sign-in?/save', { ...sso, [`groups-${kids}`]: 'kids', [`groups-${friends}`]: 'friends', [`groups-${guests}`]: 'guests' })).status).toBe(200);
	const roleOf = async (...groups: string[]) => {
		const id = `u-${groups.join('-')}`;
		await authentik({ sub: id, name: 'Robin', email: `${id}@example.com`, groups });
		return sql('SELECT role FROM users WHERE id = ?', id)[0]?.role;
	};
	const all = async () => [await roleOf('kids'), await roleOf('arrhouse-users', 'kids'), await roleOf('kids', 'friends'), await roleOf('kids', 'guests'), await roleOf('friends'), await roleOf('arrhouse-users'), await roleOf('nothing')];
	expect(await all()).toEqual([kids, kids, friends, kids, friends, 'viewer', undefined]);
	// Kids go to Friends, who come later in the list. Whoever was something else stays that.
	await boss.post(`${at}remove`, { id: friends, to: guests });
	expect(await all()).toEqual([kids, kids, guests, kids, guests, 'viewer', undefined]);
	const { html } = await boss.go('/manage/sign-in?edit=authentik');
	expect(html).toContain('From the removed role Friends');
	// And once more, when where they went goes too.
	await boss.post(`${at}remove`, { id: guests, to: 'viewer' });
	expect(await all()).toEqual([kids, kids, 'viewer', kids, 'viewer', 'viewer', undefined]);
	// Emptied, it is really gone.
	await boss.post('/manage/sign-in?/save', { ...sso, secret: '', [`groups-${friends}`]: '', [`groups-${guests}`]: '', [`groups-${kids}`]: 'kids' });
	expect(roles().map((r) => r.name)).toEqual(['Viewer', 'Kids', 'Admin']);
	expect((await authentik({ sub: 'u-late', name: 'Robin', email: 'late@example.com', groups: ['friends'] }).then((v) => v.go('/settings'))).url).not.toBe('/settings');
});

it('lets nobody give more than they have', async () => {
	await app.stop();
	await app.start({ OWNER: PEOPLE.admin.email });
	const owner = await authentik(PEOPLE.admin);
	const kids = idOf('Kids');
	const friend = await authentik(PEOPLE.friend);
	await owner.post('/manage/people', { id: 'u-friend', giving: '1', part: ['people', 'sign-in'] });
	expect((await friend.go('/manage/people')).status).toBe(200);
	expect((await friend.go('/manage/people')).html).not.toContain('/manage/people/roles');
	expect((await friend.go('/manage/people/roles')).status).toBe(403);
	expect((await friend.post(`${at}save`, { id: '', name: 'More' })).status).toBe(403);
	expect((await friend.post(`${at}remove`, { id: kids, to: 'viewer' })).status).toBe(403);
	expect((await give('plex:6', kids, friend)).status).toBe(403);
	expect((await give('plex:6', kids, owner)).status).toBe(200);
	expect((await give('plex:6', 'viewer', friend)).status).toBe(403);
	// Nor by way of the groups they are in themselves.
	expect((await friend.post('/manage/sign-in?/save', { [`groups-${kids}`]: 'kids, arrhouse-users' })).status).toBe(400);
	expect((await friend.post('/manage/sign-in?/save', { [`groups-${kids}`]: 'kids, more', 'groups-admin': 'arrhouse-users' })).status).toBe(200);
	expect(sql("SELECT value FROM settings WHERE name = 'oidc_admin_groups'")[0].value).toBe('arrhouse-admins');
});
