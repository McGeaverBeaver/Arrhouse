import { DatabaseSync } from 'node:sqlite';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error It comes with web-push and has no types.
import ece from 'http_ece';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { App, shows, Visitor, visible, wordsOf } from './app.ts';
import { control, home, invites, KEYS, LIBRARY, PEOPLE, plays, plexAccount, png, resetSeerr, resetWork, seerrState, site, startStandIns, work, type Persona, resetShelf, shelf } from './stand-ins.ts';

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let local: Visitor;

const as = async (person: Persona, path = '/') => {
	control.person = person;
	const v = new Visitor(app.url);
	return { v, page: await v.go(path) };
};
const sql = (query: string, ...args: (string | number)[]) => {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return db.prepare(query).run(...args);
	} finally {
		db.close();
	}
};
const until = async (check: () => Promise<boolean>) => {
	for (let i = 0; i < 50; i++) {
		if (await check()) return;
		await new Promise((r) => setTimeout(r, 100));
	}
	throw new Error('Waited too long.\n' + app.log);
};

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr, PLEX_APP_URL: services.radarr, GUIDE_IMAGE_URL: services.seerr }).start({ LOCAL_LOGIN: 'true' });
});
afterAll(async () => {
	await app.stop();
	services.close();
});

afterEach(() => {
	Object.assign(control.down, { plex: false, oidc: false, sonarr: false, tv: false, seerr: false, sabnzbd: false, prunerrxt: false, opendvr: false, tautulli: false });
	control.disabled.clear();
	control.offlineAccess = true;
});

const SEEN: Record<string, object> = { viewer: { who: 'everyone' }, family: { who: 'some', seen: ['role:family', 'role:admin'] }, admin: { who: 'some', seen: 'role:admin' } };
/** The number of an app, from the list an admin sees. */
const appId = (html: string, name: string) => html.match(new RegExp(`href="\\?app=(\\d+)"(?:(?!href=)[^])*?<strong[^>]*>${name}<`))![1];

describe('first setup', () => {
	it('sends a signed-out person to the local login, and only the code opens it', async () => {
		local = new Visitor(app.url);
		expect((await local.go('/')).url).toBe('/auth/local');
		expect((await local.post('/auth/local', { code: 'AAAA-AAAA-AAAA-AAAA' })).status).toBe(400);
		const code = app.code();
		expect((await local.post('/auth/local', { code })).url).toBe('/setup');
		expect((await new Visitor(app.url).post('/auth/local', { code })).status).toBe(400);
	});

	it('connects everything from a Plex sign-in and one address', async () => {
		const arr = (url: string, key: string, extra = {}) => ({ hostname: new URL(url).hostname, port: Number(new URL(url).port), apiKey: key, useSsl: false, baseUrl: '', is4k: false, isDefault: true, ...extra });
		seerrState.sonarr = [arr(services.plex, 'four-k', { is4k: true }), arr(services.sonarr, KEYS.sonarr)];
		seerrState.radarr = [arr('http://127.0.0.1:9', KEYS.radarr)];

		// Seerr alone is not enough before Plex is there.
		expect((await local.post('/manage?/fill', { url: services.seerr })).html).toContain('Connect Plex first');

		// Someone else's server is ignored, and so is an address where another server answers.
		plexAccount.servers = [{ name: 'A friend’s', id: 'machine1', owned: false, urls: [services.plex] }];
		await local.go('/auth/plex');
		expect(local.hops.at(-1)).toMatch(/\/auth#\?clientID=[\w-]+&code=pin-code&forwardUrl=http.*%2Fauth%2Fplex%2Fback/);
		expect((await local.go('/auth/plex/back')).html).toContain('doesn’t own a server');
		plexAccount.servers = [{ name: 'Impostor', id: 'other', owned: true, urls: [services.plex] }];
		await local.go('/auth/plex');
		expect((await local.go('/auth/plex/back')).html).toContain('can’t reach it');

		// With two servers the admin picks one, and the token stays on the server.
		plexAccount.servers = [{ name: 'House', id: 'machine1', owned: true, urls: ['http://127.0.0.1:9', services.plex] }, { name: 'Lake', id: 'lake', owned: true, urls: [] }];
		await local.go('/auth/plex');
		const choice = await local.go('/auth/plex/back');
		expect(choice.html).toContain('Which server should this site use?');
		expect(choice.html).not.toContain(KEYS.plex);
		expect((await local.post('/manage?/server', { server: 'machine1' })).html).toContain('House: Connected. Found 4 libraries.');

		const filled = await local.post('/manage?/fill', { url: services.seerr });
		expect(filled.html).toContain('Seerr is connected. Sonarr is connected. Radarr could not be reached');
		expect(seerrState.session).toBe('');
		seerrState.radarr = [arr(services.radarr, KEYS.radarr)];
		const again = await local.post('/manage?/fill', { url: services.seerr });
		expect(again.html).toContain('Sonarr was already connected, so it was left as it is. Radarr is connected.');
		for (const key of Object.values(KEYS)) expect(again.html).not.toContain(key);

		// A sign-in that was not finished, and one that nobody started.
		await local.go('/auth/plex');
		plexAccount.agreed = false;
		expect((await local.go('/auth/plex/back')).html).toContain('wasn’t finished');
		plexAccount.agreed = true;
		expect((await local.go('/auth/plex/back')).html).toContain('wasn’t finished');
		expect((await new Visitor(app.url).go('/auth/plex')).status).toBe(403);
	});

	it('refuses a wrong key and never shows a saved one', async () => {
		const bad = await local.post('/manage?/test', { id: 'plex', url: services.plex, key: 'nope' });
		expect(bad.html).toContain('did not accept the key');
		const wrong = await local.post('/manage?/test', { id: 'sonarr', url: services.radarr, key: KEYS.radarr });
		expect(wrong.html).toContain('This is Radarr, not Sonarr.');
		for (const id of ['plex', 'sonarr', 'radarr', 'seerr'] as const) {
			const saved = await local.post('/manage?/save', { id, url: services[id], key: KEYS[id] });
			expect(saved.html).toContain('Saved. Connected');
		}
		const page = await local.go('/manage');
		for (const key of Object.values(KEYS)) expect(page.html).not.toContain(key);
		expect(readFileSync(join(app.config, 'home.db')).includes(KEYS.plex)).toBe(false);
		expect(readFileSync(join(app.config, 'home.db-wal')).includes(KEYS.plex)).toBe(false);
	});

	it('does not send a saved key to a new address', async () => {
		const moved = await local.post('/manage?/test', { id: 'plex', url: services.sonarr, key: '' });
		expect(moved.html).toContain('please enter the key again');
	});

	it('connects authentik and reports on a test sign-in', async () => {
		const saved = await local.post('/manage/sign-in?/save', {
			issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-viewer': 'arrhouse-users, plex', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-admins'
		});
		expect(saved.html).toContain('Now run a test sign-in');
		control.person = PEOPLE.admin;
		const test = await local.go('/auth/login?test');
		expect(test.html).toContain('The test sign-in worked');
		control.offlineAccess = false;
		expect((await local.go('/auth/login?test')).html).toContain('offline_access');
		control.offlineAccess = true;
		expect((await local.go('/manage')).url).toBe('/manage');
	});

	it('ends local sessions once the switch is off', async () => {
		// Until an admin has signed in, the setup is still open.
		await as(PEOPLE.admin);
		expect((await local.go('/manage')).url).toBe('/manage');
		await app.stop();
		await app.start();
		control.person = PEOPLE.stranger;
		expect((await local.go('/manage')).url).toBe('/auth/problem');
		expect((await new Visitor(app.url).go('/auth/local')).status).toBe(404);
		expect(app.code()).toBe('');
		await until(async () => (await as(PEOPLE.admin)).page.html.includes('The Long Tide'));
	});
});

describe('signing in', () => {
	it('lands on the page that was asked for', async () => {
		const { page } = await as(PEOPLE.friend, '/search?q=orchard');
		expect(page.url).toBe('/search?q=orchard');
		expect(page.html).toContain('The Last Orchard');
	});

	it('names the account when access is refused, without a loop', async () => {
		const { v, page } = await as(PEOPLE.stranger);
		expect(page.url).toBe('/auth/problem');
		expect(page.html).toContain('pat@example.com');
		expect(page.html).toContain('Try another account');
		control.person = PEOPLE.friend;
		expect((await v.go('/auth/login?fresh')).url).toBe('/');
		expect(v.hops.length).toBe(3);
		expect(v.hops.some((h) => h.includes('prompt=login'))).toBe(true);
	});

	it('will not send people to another site afterwards', async () => {
		for (const next of ['https://evil.example', '//evil.example', '/\\evil.example', '/%0d%0a//evil.example']) {
			const { page } = await as(PEOPLE.friend, '/auth/login?next=' + encodeURIComponent(next));
			expect(page.url.startsWith('/')).toBe(true);
		}
	});

	it('refuses a callback it did not start', async () => {
		expect((await new Visitor(app.url).go('/auth/callback?code=x&state=y')).url).toBe('/auth/problem');
	});

	it('stays signed out after signing out', async () => {
		const { v } = await as(PEOPLE.friend);
		expect((await v.post('/auth/logout', {})).url).toBe('/auth/signed-out');
	});

	it('refuses posts from other sites', async () => {
		const { v } = await as(PEOPLE.admin);
		const r = await v.go('/manage?/remove', { method: 'POST', body: new URLSearchParams({ id: 'plex' }), headers: { origin: 'https://evil.example' } });
		expect(r.status).toBe(403);
	});
});

describe('staying signed in', () => {
	const age = (sub: string, minutes: number) => sql('UPDATE sessions SET checked_at = ? WHERE user_id = ?', Date.now() - minutes * 60_000, sub);

	it('survives a night, and asks authentik once for simultaneous requests', async () => {
		const { v } = await as(PEOPLE.friend);
		sql("DELETE FROM sessions WHERE user_id = 'u-friend' AND checked_at < ?", Date.now() - 1000);
		age('u-friend', 9 * 60);
		control.counts.refresh = 0;
		const pages = await Promise.all([v.go('/'), v.go('/search?q=tide'), v.go('/apps')]);
		expect(pages.map((p) => p.url)).toEqual(['/', '/search?q=tide', '/apps']);
		expect(control.counts.refresh).toBe(1);
	});

	it('shuts out a disabled account at the next check', async () => {
		const { v } = await as(PEOPLE.family);
		control.disabled.add('u-family');
		age('u-family', 16);
		control.person = PEOPLE.stranger;
		expect((await v.go('/')).url).toBe('/auth/problem');
		control.disabled.clear();
	});

	it('picks up a changed role', async () => {
		const { v } = await as(PEOPLE.admin, '/manage');
		const groups = PEOPLE.admin.groups;
		PEOPLE.admin.groups = ['arrhouse-users'];
		age('u-admin', 16);
		expect((await v.go('/manage')).status).toBe(403);
		PEOPLE.admin.groups = groups;
	});

	it('keeps people in for an hour while authentik is down, then says so', async () => {
		const { v } = await as(PEOPLE.friend);
		control.down.oidc = true;
		age('u-friend', 40);
		expect((await v.go('/')).url).toBe('/');
		age('u-friend', 80);
		const page = await v.go('/');
		expect(page.url).toBe('/auth/problem');
		expect(page.html).toContain('Sign-in isn’t working right now');
		control.down.oidc = false;
		// The session itself is still good once authentik is back.
		expect((await v.go('/')).url).toBe('/');
	});
});

describe('what each person can see', () => {
	it('shows only the libraries shared with them', async () => {
		const { v, page } = await as(PEOPLE.friend);
		expect(page.html).toContain('The Long Tide');
		expect(page.html).not.toContain('Private Home Video');
		expect((await v.go('/title/301')).status).toBe(404);
		expect((await v.go('/img/301/poster')).status).toBe(404);
		const found = (await v.go('/search?q=private')).html;
		expect(found).not.toContain('/title/301');
		expect(found).not.toContain('/img/301');
		expect((await v.go('/title/101')).html).toContain('Play in Plex');
		const admin = await as(PEOPLE.admin);
		expect((await admin.v.go('/title/301')).status).toBe(200);
	});

	it('explains an unmatched Plex account, and lets an admin link it', async () => {
		const { v, page } = await as(PEOPLE.family);
		expect(page.html).toContain('couldn’t find your Plex account');
		const admin = await as(PEOPLE.admin);
		const saved = await admin.v.post('/manage/people', { id: 'u-family', account: 'sam.plex@example.com' });
		expect(saved.html).toContain('Saved.');
		const home = (await v.go('/')).html;
		expect(home).toContain('Kitchen Rivals');
		expect(home).not.toContain('/title/101');
		// They have no movie library, so no new movies are announced either.
		expect(home).not.toContain('Deep Field');
	});

	it('invites someone to Plex with only the picked libraries, for admins alone', async () => {
		const { v } = await as(PEOPLE.family);
		expect((await v.go('/manage/people/libraries')).status).toBe(403);
		expect((await v.post('/manage/people', { id: 'invite', who: 'new@example.com', library: '71' })).status).toBe(403);
		const admin = await as(PEOPLE.admin);
		const { list } = JSON.parse((await admin.v.go('/manage/people/libraries')).html) as { list: { id: string; name: string }[] };
		expect(list.at(-1)).toEqual({ id: '79', name: 'Tom & music' });
		const invite = (who: string, library: string) => admin.v.post('/manage/people', { id: 'invite', who, library });
		expect((await invite('new@example.com', '')).html).toContain('Those libraries changed');
		expect((await admin.v.post('/manage/people', { id: 'invite', who: 'new@example.com' })).html).toContain('Pick at least one library');
		expect((await invite('', '71')).html).toContain('Enter their email or Plex username');
		expect((await invite('new@example.com', '99')).html).toContain('Those libraries changed');
		expect((await invite('Dana@example.com', '71')).html).toContain('already has access');
		invites.fail = '<?xml version="1.0"?><Response code="1" status="You&apos;re already sharing with this user."/>';
		expect((await invite('new@example.com', '71')).html).toMatch(/Plex said: You('|&#39;)re already sharing/);
		invites.fail = String.raw`{"errors":[{"message":"Trop d\u00e9j\u00e0 \"vu\""}]}`;
		expect((await invite('new@example.com', '71')).html).toMatch(/Plex said: Trop déjà ("|&quot;|&#34;)vu/);
		invites.fail = '<Response code="1" status="No &#99999999999; here"/>';
		expect((await invite('new@example.com', '71')).html).toContain('Plex said: No \ufffd here');
		invites.fail = 'silent';
		expect((await invite('new@example.com', '71')).html).toContain('whether the invite went out');
		invites.fail = '';
		expect(invites.sent).toEqual([]);
		expect((await invite('new@example.com', '71')).html).toContain('Invite sent to new@example.com.');
		expect(invites.sent).toEqual([{ who: 'new@example.com', ids: [71], to: 'machine1' }]);
		expect((await admin.v.go('/manage/changes')).html).toContain('Invited new@example.com to Plex, with ');
	});

	it('shows the week ahead without titles they cannot watch', async () => {
		const { page } = await as(PEOPLE.friend);
		expect(page.html).toContain('Season finale');
		expect(page.html).toContain('Deep Field');
		expect(page.html).not.toContain('Hidden Show');
		expect(page.html).not.toContain('Cinema Only');
		expect(page.html).toContain('3 new episodes');
	});

	it('keeps Manage for admins, on every page and action', async () => {
		const { v } = await as(PEOPLE.family);
		for (const path of ['/manage', '/manage/activity', '/activity', '/activity/tv', '/activity/pick?id=sonarr-5', '/manage/sign-in', '/manage/apps', '/manage/people', '/manage/changes', '/manage/appearance']) {
			expect((await v.go(path)).status).toBe(403);
			expect((await v.go(path.replace(/(\?|$)/, '/__data.json$1'))).status).toBe(403);
		}
		expect((await v.post('/manage?/remove', { id: 'plex' })).status).toBe(403);
		for (const action of ['all', 'download', 'fix', 'stuck', 'keep']) expect((await v.post(`/activity?/${action}`, { id: 'sonarr-5', do: 'remove' })).status).toBe(403);
		expect((await v.post('/activity/pick', { id: 'sonarr-5', work: '11' })).status).toBe(403);
		expect((await v.go('/manage/title/101')).status).toBe(403);
		expect((await v.go('/manage/title/101', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"do":"remove","id":31,"files":true}' })).status).toBe(403);
		expect((await v.post('/manage/apps?/save', { id: '0', name: 'x', url: 'https://x.example', who: 'everyone' })).status).toBe(403);
	});

	it('gives each role its own apps', async () => {
		const admin = await as(PEOPLE.admin);
		const add = (name: string, minRole: string, url = 'https://photos.example.com') => admin.v.post('/manage/apps?/save', { id: '0', name, url, ...SEEN[minRole], group: 'Everyday', description: '' });
		// Without an app to see there is no Apps in the menu, and admins add the first one in Settings.
		const inMenu = async (v: Visitor) => (await v.go('/settings/home')).html.includes('href="/apps"');
		const shortcuts = async () => JSON.stringify((JSON.parse((await admin.v.go('/manifest.webmanifest')).html) as { shortcuts: object[] }).shortcuts);
		const { v: viewer } = await as(PEOPLE.friend);
		expect(await inMenu(admin.v)).toBe(false);
		expect((await admin.v.go('/settings/home')).html).toContain('href="/manage/apps"');
		expect(await shortcuts()).not.toContain('/apps');
		await add('Short', 'family');
		expect([await inMenu(admin.v), await inMenu(viewer)]).toEqual([true, false]);
		expect(await shortcuts()).toContain('/apps');
		await admin.v.post('/manage/apps?/remove', { id: appId((await admin.v.go('/manage/apps')).html, 'Short') });
		expect(await inMenu(admin.v)).toBe(false);
		await add('Wiki', 'viewer');
		expect(await inMenu(viewer)).toBe(true);
		await add('Photos', 'family');
		await add('Router', 'admin');
		expect((await add('Bad', 'viewer', 'javascript:alert(1)')).status).toBe(400);
		const friend = (await as(PEOPLE.friend, '/apps')).page.html;
		expect(friend).toContain('Wiki');
		expect(friend).not.toMatch(/Photos|Router/);
		const family = (await as(PEOPLE.family, '/apps')).page.html;
		expect(family).toContain('Photos');
		expect(family).not.toContain('Router');
	});

	it('limits an app to authentik groups, and lets people arrange their own', async () => {
		const admin = (await as(PEOPLE.admin)).v;
		const id = appId;
		expect((await admin.post('/manage/apps?/save', { id: '0', name: 'Cloud', url: 'https://cloud.example.com', who: 'some', seen: 'role:admin', groups: 'nextcloud_users, arrhouse-users' })).html).toContain('Added Cloud.');
		const cloud = id((await admin.go('/manage/apps')).html, 'Cloud');
		expect((await admin.go('/apps')).html).toContain('https://cloud.example.com');
		const family = (await as(PEOPLE.family)).v;
		expect((await family.go('/apps')).html).not.toContain('cloud.example.com');
		expect((await family.go('/requests')).html).not.toContain('cloud.example.com');

		const friend = (await as(PEOPLE.friend)).v;
		const menu = async (v: Visitor) => [...(await v.go('/requests')).html.matchAll(/aria-label="(\w+), opens in a new tab"/g)].map((m) => m[1]);
		expect(await menu(friend)).toEqual(['Wiki', 'Cloud']);
		// Off is off everywhere, whichever page it was done on.
		await friend.post('/apps?/arrange', { groups: '[]', away: cloud });
		expect(await menu(friend)).toEqual(['Wiki']);
		expect((await friend.go('/apps')).html).not.toMatch(/<strong[^>]*>Cloud</);
		expect((await friend.go('/settings/menu')).html).toMatch(/aria-checked="false" aria-label="Show Cloud"/);
		await friend.post('/settings/menu?/save', { order: cloud, away: '' });
		expect((await friend.go('/apps')).html).toMatch(/<strong[^>]*>Cloud</);
		expect(await menu(friend)).toEqual(['Cloud', 'Wiki']);

		// The menu follows the order someone puts it in, and nobody else's changes.
		await admin.post('/manage/apps?/save', { id: '0', name: 'Notes', url: 'https://notes.example.com', who: 'everyone' });
		const notes = id((await admin.go('/manage/apps')).html, 'Notes');
		expect(await menu(friend)).toEqual(['Cloud', 'Wiki', 'Notes']);
		await family.post('/settings/menu?/save', { order: `${notes},${cloud}`, away: cloud });
		expect(await menu(family)).toEqual(['Notes', 'Wiki', 'Photos']);
		await friend.post('/settings/menu?/save', { order: `${notes},999,x,${cloud}`, away: '999,x' });
		expect(await menu(friend)).toEqual(['Notes', 'Cloud', 'Wiki']);
		expect((await friend.post('/settings/menu?/save', { order: cloud })).status).toBe(400);
		expect((await friend.post('/settings/menu?/reset', {})).html).toContain('usual order again');
		expect(await menu(friend)).toEqual(['Wiki', 'Cloud', 'Notes']);
		await admin.post('/manage/apps?/remove', { id: notes });

		// Losing the group takes the app out of the menu too, and removing the app leaves nothing behind.
		await admin.post('/manage/apps?/save', { id: cloud, name: 'Cloud', url: 'https://cloud.example.com', who: 'some', seen: ['role:admin', 'group:nextcloud_users'] });
		expect((await friend.go('/requests')).html).not.toContain('cloud.example.com');
		await admin.post('/manage/apps?/save', { id: cloud, name: 'Cloud', url: 'https://cloud.example.com', who: 'everyone' });
		expect((await friend.go('/requests')).html).toContain('cloud.example.com');
		await admin.post('/manage/apps?/remove', { id: cloud });
		expect((await friend.go('/requests')).status).toBe(200);
	});

	it('gives everyone the same order of apps, until they make their own', async () => {
		const admin = (await as(PEOPLE.admin)).v;
		const friend = (await as(PEOPLE.friend)).v;
		const family = (await as(PEOPLE.family)).v;
		const menu = async (v: Visitor) => [...(await v.go('/requests')).html.matchAll(/aria-label="(\w+), opens in a new tab"/g)].map((m) => m[1]).filter((n) => n.length === 2).join(' ');
		const ids: Record<string, string> = {};
		for (const name of ['Aa', 'Bb', 'Cc', 'Dd', 'Ee', 'Ff', 'Gg']) {
			await admin.post('/manage/apps?/save', { id: '0', name, url: `https://${name.toLowerCase()}.example.com`, ...SEEN[name === 'Cc' ? 'family' : 'viewer'] });
			ids[name] = appId((await admin.go('/manage/apps')).html, name);
		}
		const list = (names: string) => names.split(' ').filter(Boolean).map((n) => ids[n]).join();
		const mine = (v: Visitor, order: string, away = '') => v.post('/settings/menu?/save', { order: list(order), away: list(away) });
		expect([await menu(friend), await menu(family)]).toEqual(['Aa Bb Dd Ee Ff Gg', 'Aa Bb Cc Dd Ee Ff Gg']);

		// Turning one off keeps the order everybody has. Another order is their own from then on.
		await mine(family, '', 'Bb');
		await mine(friend, 'Ff Aa Dd Ee Gg Bb');
		await admin.post('/manage/apps?/order', { order: list('Gg Bb') });
		expect(await menu(admin)).toMatch(/^Gg Bb Aa/);
		expect((await friend.post('/manage/apps?/order', { order: list('Aa') })).status).toBe(403);
		expect([await menu(friend), await menu(family)]).toEqual(['Ff Aa Dd Ee Gg Bb', 'Gg Aa Cc Dd Ee Ff']);

		// The Apps page has groups and an order of its own. Neither changes the other.
		const page = async (v: Visitor) => [...(await v.go('/apps')).html.replace(/<nav[^]*?<\/nav>/, '').matchAll(/<h2[^>]*>([^<]*)<|<strong[^>]*>(\w+)</g)].map((m) => (m[1] ? `${m[1]}:` : m[2])).join(' ').replace(/ ?Everyday:( Wiki| Photos| Router)*/, '').trim();
		const arrange = (v: Visitor, path: string, groups: [string, string][], away = '') =>
			v.post(path, { groups: JSON.stringify(groups.map(([name, apps]) => ({ name, ids: apps.split(' ').filter(Boolean).map((a) => Number(ids[a])) }))), away: ids[away] ?? '' });
		expect(await page(friend)).toBe('Aa Bb Dd Ee Ff Gg');
		await arrange(friend, '/apps?/arrange', [['TV', 'Gg Cc'], ['Empty', ''], ['Family', 'Bb Aa Ee Ff'], ['TV', 'Dd']], 'Aa');
		expect(await page(friend)).toBe('TV: Gg Dd Family: Bb Ee Ff');
		// Aa was turned off here, so it is gone from the menu too. The rest of the menu stays as it was.
		expect(await menu(friend)).toBe('Ff Dd Ee Gg Bb');
		expect((await friend.go('/apps')).html).toContain('1 hidden</a>');
		expect((await friend.go('/settings/menu')).html.match(/aria-checked="false"/g)).toHaveLength(1);
		await mine(family, '');
		expect((await family.go('/apps')).html).not.toContain('hidden</a>');
		expect((await friend.go('/apps?arrange')).html).toContain('Hide Aa');
		expect(await page(family)).toBe('Aa Bb Cc Dd Ee Ff Gg');
		await mine(friend, 'Ee Ff Bb', 'Aa');
		expect([await menu(friend), await page(friend)]).toEqual(['Ee Ff Bb Dd Gg', 'TV: Gg Dd Family: Bb Ee Ff']);
		expect((await friend.post('/apps?/arrange', { groups: '{"a":1}' })).status).toBe(400);

		// What everyone starts with. People who arranged their own keep it, and no menu moves.
		expect((await arrange(friend, '/manage/apps/arrange?/save', [['Mine', 'Aa']])).status).toBe(403);
		const menus = [await menu(admin), await menu(family)];
		await arrange(admin, '/manage/apps/arrange?/save', [['Kids', 'Ff Aa'], ['House', 'Cc Bb']]);
		expect(await page(family)).toBe('Kids: Ff Aa House: Cc Bb Dd Ee Gg');
		expect(await page(friend)).toBe('TV: Gg Dd Family: Bb Ee Ff');
		expect([await menu(admin), await menu(family)]).toEqual(menus);
		await friend.post('/apps?/reset', {});
		expect(await page(friend)).toBe('Kids: Ff House: Bb Dd Ee Gg');
		await arrange(friend, '/apps?/arrange', []);
		for (const id of Object.values(ids)) await admin.post('/manage/apps?/remove', { id });
	});

	it('gives everyone their own settings, and keeps the phone app an admin picked', async () => {
		const admin = (await as(PEOPLE.admin)).v;
		const friend = (await as(PEOPLE.friend)).v;
		const photos = { id: '0', name: 'Photos', url: 'https://photos.example.com', who: 'everyone' };
		const list = (await admin.post('/manage/apps?/save', { ...photos, native: 'immich' })).html;
		// The newest of two with this name.
		const added = appId(list.slice(list.lastIndexOf('href="?app=')), 'Photos');
		expect((await admin.go(`/manage/apps?app=${added}`)).html).toMatch(/value="immich"[^>]*selected/);
		const settings = (await friend.go('/settings')).html;
		expect(settings).toMatch(/My apps[^]*Home page[^]*This device[^]*Dana Friend[^]*Sign out/);
		for (const path of ['/settings', '/settings/menu', '/settings/home', '/settings/device']) expect((await friend.go(path)).html).not.toMatch(/href="\/(manage|activity)|>Site</);
		expect((await friend.go('/settings/menu')).html).toContain('Show Photos');
		expect((await friend.go('/settings/home')).html).toContain('Only your own Home.');
		const own = (await admin.go('/settings')).html;
		for (const path of ['/activity', '/manage', '/manage/people', '/manage/apps', '/manage/sign-in', '/manage/appearance']) expect(own).toContain(`href="${path}"`);
		// Older notifications and bookmarks.
		expect((await admin.go('/manage/activity?added=1')).url).toBe('/activity?added=1');
		expect((await admin.go('/manage/tv')).url).toBe('/activity/tv');
		expect((await friend.go('/manage/tv')).status).toBe(403);
		// Another spelling of the same address is the same page.
		for (const path of ['/%6danage/people', '/manage/%70eople', '/m%61nage', '/%61ctivity', '/%6danage/people/__data.json', '/%6danage/streams']) expect((await friend.go(path)).status, path).toBe(403);
		expect((await friend.post('/%6danage/apps?/save', { ...photos, name: 'Sneaky' })).status).toBe(403);
		expect((await admin.go('/manage/apps')).html).not.toContain('Sneaky');
		for (const path of ['/%6danage/people', '/%69mg/app/1', '/%73earch']) expect((await fetch(app.url + path, { method: 'POST', headers: { origin: app.url } })).status, path).toBe(401);
		// Without a phone's script, every link is the plain website.
		const apps = (await friend.go('/apps')).html;
		expect(apps).toContain('href="https://photos.example.com/"');
		expect(apps).not.toContain('Sign out');
		expect((await friend.post('/manage/home?/order', { order: 'week' })).status).toBe(403);
		expect((await friend.post('/settings/home?/order', { order: 'week' })).html).toContain('Saved.');
		await friend.post('/settings/home?/order', { for: 'reset' });
		await admin.post('/manage?/phone', {});
		expect((await friend.go('/')).html).toMatch(/plexApp:\s*false/);
		await admin.post('/manage?/phone', { plexApp: 'on' });
		const id = appId((await admin.go('/manage/apps')).html, 'Photos');
		await admin.post('/manage/apps?/remove', { id });
	});

	it('shows an app to chosen people only, not even to other admins', async () => {
		const admin = (await as(PEOPLE.admin)).v;
		const friend = (await as(PEOPLE.friend)).v;
		const family = (await as(PEOPLE.family)).v;
		const scans = { name: 'Scans', url: 'https://scans.example.com', who: 'some' };
		const sees = async (v: Visitor) => shows((await v.go('/apps')).html, 'Scans');
		expect((await admin.post('/manage/apps?/save', { id: '0', ...scans })).html).toContain('Pick at least one group or person.');
		expect((await admin.post('/manage/apps?/save', { id: '0', ...scans, emails: 'nobody' })).status).toBe(400);
		await admin.post('/manage/apps?/save', { id: '0', ...scans, seen: 'id:u-friend' });
		expect([await sees(friend), await sees(family), await sees(admin)]).toEqual([true, false, false]);

		const { html } = await admin.go('/manage/apps');
		expect(html).toContain('Only Dana Friend');
		const id = appId(html, 'Scans');
		await admin.post('/settings/menu?/save', { order: id, away: '' });
		expect((await admin.go('/')).html).not.toContain('scans.example.com');
		expect((await friend.go('/')).html).toContain('scans.example.com');

		// Someone who still has to sign in is picked by email, in any spelling, and gets the app when they do.
		await admin.post('/manage/apps?/save', { id, ...scans, emails: 'New.Person@example.com' });
		expect((await admin.go('/manage/apps')).html).toContain('Only new.person@example.com');
		expect((await friend.go('/')).html).not.toContain('scans.example.com');
		const later = (await as(PEOPLE.newcomer)).v;
		expect(await sees(later)).toBe(true);
		expect((await admin.go('/manage/apps')).html).toContain('Only Nell New');

		await admin.post('/manage/apps?/save', { id, ...scans, who: 'everyone' });
		expect([await sees(family), await sees(admin)]).toEqual([true, true]);
		await admin.post('/manage/apps?/remove', { id });
	});

	it('shows an app to groups and single people together', async () => {
		const admin = (await as(PEOPLE.admin)).v;
		const friend = (await as(PEOPLE.friend)).v;
		const family = (await as(PEOPLE.family)).v;
		const other = (await as(PEOPLE.newcomer)).v;
		const who = async () => (await Promise.all([admin, family, friend, other].map(async (v) => shows((await v.go('/apps')).html, 'Scans')))).map(Number).join('');
		let id = '0';
		const save = async (seen: string[], more: Record<string, string> = {}) => {
			const { html } = await admin.post('/manage/apps?/save', { id, name: 'Scans', url: 'https://scans.example.com', who: 'some', seen, ...more });
			id = appId((await admin.go('/manage/apps')).html, 'Scans');
			return html;
		};
		await save(['role:family', 'id:u-friend']);
		expect(await who()).toBe('0110');
		expect((await admin.go('/manage/apps')).html).toContain('Only Family, Dana Friend');
		await save(['role:admin', 'role:family', 'id:u-friend', 'nonsense', 'role:owner']);
		expect(await who()).toBe('1110');
		// Two groups of the sign-in provider, one of them typed, and a person by address.
		await save(['group:arrhouse-family', 'id:u-friend'], { groups: 'arrhouse-admins' });
		expect(await who()).toBe('1110');
		await save(['role:viewer']);
		expect(await who()).toBe('0011');
		await save(['role:viewer', 'role:family', 'role:admin', 'id:u-friend']);
		expect(await who()).toBe('1111');
		expect((await admin.go('/manage/apps')).html).not.toContain('Only Viewers');
		expect((await save(['nonsense']))).toContain('Pick at least one group or person.');
		await admin.post('/manage/apps?/remove', { id });
	});

	it('asks for sign-in everywhere else', async () => {
		control.person = PEOPLE.stranger;
		const out = new Visitor(app.url);
		expect((await out.go('/img/101/poster')).status).toBe(401);
		expect((await out.post('/manage?/remove', { id: 'plex' })).status).toBe(401);
		expect((await out.go('/title/101')).url).toBe('/auth/problem');
		expect((await out.go('/health')).html).toBe('ok');
	});
});

describe('requests', () => {
	const later = 'Harbourmouth';
	const reload = async () => {
		// The app looks at Seerr once a minute by itself. Any change through the app makes it look now.
		const admin = await as(PEOPLE.admin);
		await admin.v.post('/requests?/decide', { id: '999', choice: 'approve' });
		return admin.v;
	};

	it('finds titles outside the library, with spaces and punctuation', async () => {
		const { v, page } = await as(PEOPLE.friend, '/search?q=har');
		expect(page.html).toContain('The Harp Maker');
		expect(page.html).toContain(later);
		expect(page.html).not.toContain('Adult Thing');
		expect(page.html).not.toContain('Harry Person');
		await v.go('/search?q=' + encodeURIComponent("the harp (maker)'s + co!"));
		expect(seerrState.searches).toContain("the harp (maker)'s + co!");
		const kitchen = (await v.go('/search?q=kitchen')).html;
		expect(kitchen).toContain('partial:["201"]');
		expect((await v.go('/search?q=private+home')).html).toContain('Not shared with you');
	});

	it('asks under the person’s own account, and waits for approval', async () => {
		const { v } = await as(PEOPLE.friend);
		const made = await v.post('/title/movie-501?/request', { title: 'movie-501' });
		expect(made.html).toContain('It’s waiting for approval');
		expect(seerrState.requests).toMatchObject([{ status: 1, requestedBy: { id: 2 }, media: { tmdbId: 501 } }]);
		expect((await v.go('/requests')).html).toContain('Waiting for approval');
		expect((await v.go('/')).html).toContain('Your requests');
		expect((await v.go('/search?q=harp')).html).toContain('Waiting for approval');
	});

	it('never lets someone without a Seerr account ask as the owner', async () => {
		control.person = PEOPLE.family;
		sql("UPDATE users SET plex_account = '' WHERE id = 'u-family'");
		const { v } = await as(PEOPLE.family);
		const count = seerrState.requests.length;
		const tried = await v.post('/title/movie-503?/request', { title: 'movie-503' });
		expect(tried.status).toBe(400);
		expect(tried.html).toContain('aren’t set up for');
		expect(seerrState.requests.length).toBe(count);
		const admin = await as(PEOPLE.admin);
		await admin.v.post('/manage/people', { id: 'u-family', account: '', seerr: '3' });
		expect((await v.post('/title/movie-503?/request', { title: 'movie-503' })).html).toContain('Requested and approved.');
		expect(seerrState.requests.at(-1)).toMatchObject({ status: 2, requestedBy: { id: 3 } });
	});

	it('keeps people out of each other’s requests', async () => {
		const { v } = await as(PEOPLE.family);
		const id = String(seerrState.requests.find((r) => r.requestedBy.id === 2)!.id);
		// Everyone sees what was asked for and by whom, but only admins get to decide.
		const all = await v.go('/requests');
		expect(all.html).toContain('Asked for by Dana');
		expect(all.html).not.toMatch(/Waiting for you|>Approve<|>Decline<|Cancel request|aria-label="Quality/);
		expect((await v.go('/requests?show=mine')).html).not.toContain('The Harp Maker');
		// Looking for the same thing shows who asked for it, without a button that would be refused.
		const found = await v.go('/title/movie-501');
		expect(found.html).toContain('Requested by Dana');
		expect(found.html).not.toContain('?/request');
		expect((await v.go('/search?q=harp')).html).toContain('asked:"Dana"');
		expect((await v.post('/requests?/cancel', { id })).status).toBe(400);
		expect((await v.post('/requests?/decide', { id, choice: 'approve' })).status).toBe(403);
		expect(seerrState.requests.find((r) => r.id === Number(id))?.status).toBe(1);
	});

	it('asks only for the seasons that are missing', async () => {
		const { v } = await as(PEOPLE.friend);
		const page = await v.go('/title/201');
		expect(page.html).toMatch(/number:3,name:"Season 3"[^}]*url:"",status:\{[^}]*\},canRequest:true/);
		await v.post('/title/201?/request', { title: 'tv-9201', season: '3' });
		expect(seerrState.requests.at(-1)).toMatchObject({ type: 'tv', seasons: [{ seasonNumber: 3 }] });
		// A season that is here already can't be asked for.
		expect((await v.post('/title/201?/request', { title: 'tv-9201', season: '1' })).status).toBe(400);
		// The limit was two requests.
		expect((await v.post('/title/201?/request', { title: 'tv-9201' })).html).toContain('reached your request limit');
	});

	it('shows admins every active request once, with everyone who asked', async () => {
		const before = seerrState.requests;
		const media = { id: 50, tmdbId: 502, mediaType: 'tv', status: 3, seasons: [], downloadStatus: [] };
		const ask = (id: number, by: number, status: number, seasons: number[], on = media) => ({
			id, status, type: on.mediaType, is4k: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), media: on,
			seasons: seasons.map((seasonNumber) => ({ seasonNumber, status: 2 })), requestedBy: seerrState.users.find((u) => u.id === by)!
		});
		seerrState.requests = [...before, ask(80, 2, 2, [1, 2]), ask(81, 3, 2, [3]), ask(82, 2, 2, [4]), ask(83, 3, 4, [], { ...media, id: 51, tmdbId: 503, mediaType: 'movie' })];
		const admin = await reload();
		const html = visible((await admin.go('/requests')).html);
		expect(html.match(/<strong[^>]*>Harbourmouth/g)).toHaveLength(1);
		expect(html).toContain('Asked for by Dana (seasons 1, 2 and 4) and Sam (season 3)');
		expect(html).toContain('Not here yet');
		// The one that needs a hand comes first, and can be tried again.
		expect(html.indexOf('Hard Water')).toBeLessThan(html.indexOf('Harbourmouth'));
		expect(html).toContain('Try Hard Water again');
		expect(visible((await admin.go('/requests?show=mine')).html)).not.toMatch(/Harbourmouth|Waiting for you/);
		// Everyone else sees the same, without the buttons and without anyone's email address.
		seerrState.users[1].displayName = 'dana@example.com';
		await reload();
		const { v } = await as(PEOPLE.family);
		const theirs = visible((await v.go('/requests')).html);
		expect(theirs).toContain('Asked for by dana (seasons 1, 2 and 4) and you (season 3)');
		expect(theirs).not.toMatch(/dana@|Try Hard Water again|Waiting for you|<select/);
		expect((await v.go('/requests/__data.json')).html).not.toContain('dana@');
		// A season nobody asked for can still be requested, and the others can't.
		seerrState.requests = seerrState.requests.filter((r) => r.id !== 82);
		await reload();
		const show = (await v.go('/title/tv-502')).html;
		expect(show).toMatch(/number:3,[^}]*status:\{[^}]*\},canRequest:false/);
		expect(show).toMatch(/number:4,[^}]*status:\{[^}]*\},canRequest:true/);
		expect(show).toContain('asked:"dana (seasons 1 and 2) and you (season 3)"');
		seerrState.users[1].displayName = 'Dana';
		seerrState.requests = before;
		await reload();
	});

	it('lets admins approve and decline, and writes it down', async () => {
		const { v, page } = await as(PEOPLE.admin, '/requests');
		expect(page.html).toContain('Waiting for you');
		expect(page.html).toContain('Asked for by Dana');
		const [first, second] = seerrState.requests.filter((r) => r.status === 1);
		// The quality can be changed on the way, and everything else about the request stays as it was.
		expect(page.html).toMatch(/<option value="" ?>HD 1080p<\/option>.*<option value="6" ?>Ultra HD 4K<\/option>/);
		expect(page.html).not.toContain('Only 4K');
		expect((await v.post('/requests?/decide', { id: String(first.id), choice: 'approve', quality: '99' })).status).toBe(400);
		expect(first.status).toBe(1);
		Object.assign(first, { rootFolder: '/data/movies/kids', tags: [7] });
		expect((await v.post('/requests?/decide', { id: String(first.id), choice: 'approve', quality: '6' })).html).toContain('Approved.');
		expect(first.changed).toEqual({ mediaType: 'movie', serverId: 1, profileId: 6, rootFolder: '/data/movies/kids', tags: [7] });
		await v.post('/requests?/decide', { id: String(second.id), choice: 'decline' });
		expect([first.status, second.status]).toEqual([2, 3]);
		expect((await v.go('/manage/changes')).html).toContain('Approved the request for The Harp Maker by Dana');
	});

	it('shows progress in plain words, up to ready', async () => {
		const harp = seerrState.requests.find((r) => r.media.tmdbId === 501)!;
		harp.media.status = 3;
		harp.media.downloadStatus = [{ size: 1000, sizeLeft: 400, status: 'downloading', estimatedCompletionTime: new Date(Date.now() + 12 * 60_000).toISOString() }];
		await reload();
		const { v } = await as(PEOPLE.friend);
		const page = (await v.go('/title/movie-501')).html;
		expect(page).toContain('Downloading, about 12 minutes left');
		expect(page).toContain('aria-valuenow="60"');
		expect((await v.go('/requests')).html).not.toMatch(/Sonarr|Radarr|SABnzbd|Seerr/);
		harp.media.downloadStatus = [];
		harp.media.status = 5;
		harp.status = 5;
		await reload();
		// Until it is in Plex, which tests/landing.test.ts goes on with.
		expect((await v.go('/requests')).html).toContain('Downloaded, but not in Plex yet');
	});

	it('takes back a waiting request, but not an approved one', async () => {
		seerrState.users[1].left = 5;
		const { v } = await as(PEOPLE.friend);
		await v.post('/title/movie-504?/request', { title: 'movie-504' });
		const mine = seerrState.requests.at(-1)!;
		expect(mine.media.tmdbId).toBe(504);
		await v.post('/requests?/cancel', { id: String(mine.id) });
		expect(seerrState.requests).not.toContain(mine);
	});

	it('keeps the rest working when Seerr is down', async () => {
		control.down.seerr = true;
		const { v, page } = await as(PEOPLE.friend);
		expect(page.html).toContain('The Long Tide');
		expect((await v.go('/search?q=orchard')).html).toContain('The Last Orchard');
		expect((await v.go('/title/201')).status).toBe(200);
		expect((await v.go('/requests')).status).toBe(200);
		expect((await v.go('/title/movie-777')).status).toBe(502);
	});

	describe('what each person may do', () => {
		const SAME = { movies: 'seerr', shows: 'seerr', apps: 'on' };
		const [sam, dana] = [() => seerrState.users[2], () => seerrState.users[1]];
		const has = (bits: number, bit: number) => (bits & bit) !== 0;
		let admin: Visitor;
		let family: Visitor;
		const save = (fields: Record<string, string>) => admin.post('/manage/people', fields);
		const forSam = (fields: Record<string, string>) => save({ id: 'u-family', rules: 'own', ...SAME, ...fields });
		const kept = {} as Pick<typeof seerrState, 'users' | 'media' | 'requests'>;
		beforeAll(async () => {
			Object.assign(kept, { users: structuredClone(seerrState.users), media: seerrState.media, requests: seerrState.requests });
			seerrState.requests = [];
			seerrState.media = seerrState.media.filter((m) => m.id < 3);
			Object.assign(sam(), { permissions: 32 | 128 | 1024 | 8_388_608 | 4_194_304, left: 99 });
			Object.assign(dana(), { permissions: 32, left: 99 });
			admin = await reload();
			family = (await as(PEOPLE.family)).v;
		});

		it('shows who has access, and when they were last here', async () => {
			const { html } = await admin.go('/manage/people');
			expect(html).toContain('Here now');
			expect(html).toContain('Movies: as set in Seerr · Shows: as set in Seerr');
			expect((await admin.go('/manage/people?who=u-family')).html).toMatch(/Signed in<\/dt>/);
		});

		it('changes nothing in Seerr until something is decided', async () => {
			const before = seerrState.users.map((u) => u.permissions);
			expect((await save({ id: 'everyone', ...SAME })).html).toContain('Saved.');
			expect(seerrState.users.map((u) => u.permissions)).toEqual(before);
			for (const wrong of [{ movies: 'all' }, { shows: 'auto', seasonMax: '-1' }, { shows: 'auto', days: '0' }, { movies: 'auto', movieMax: 'x' }] as Record<string, string>[])
				expect((await forSam(wrong)).status).toBe(400);
			expect(seerrState.users.map((u) => u.permissions)).toEqual(before);
		});

		it('takes extra apps away, on every page', async () => {
			await forSam({});
			await save({ id: 'u-family', rules: 'own', movies: 'seerr', shows: 'seerr' });
			const page = await family.go('/');
			expect(page.html).not.toContain('href="/apps"');
			expect((await family.go('/apps')).url).toBe('/');
			expect((await (await as(PEOPLE.friend)).v.go('/apps')).url).toBe('/apps');
			await save({ id: 'u-family', rules: 'same' });
			expect((await family.go('/apps')).url).toBe('/apps');
		});

		it('allows only movies, also in Seerr itself', async () => {
			expect((await forSam({ movies: 'ask', shows: 'no' })).html).toContain('Seerr was updated for 1 person');
			const p = sam().permissions;
			expect([has(p, 32), has(p, 262_144), has(p, 524_288), has(p, 128 | 256 | 512)]).toEqual([false, true, false, false]);
			// The watchlist and 4K follow, and anything else stays as it was.
			expect([has(p, 8_388_608), has(p, 16_777_216), has(p, 33_554_432), has(p, 1024), has(p, 2048), has(p, 4096), has(p, 4_194_304)]).toEqual([false, true, false, false, true, false, true]);
			expect(dana().permissions).toBe(32);
			const no = await family.post('/title/tv-502?/request', { title: 'tv-502' });
			expect(no.status).toBe(400);
			expect(no.html).toContain('isn’t allowed to request shows');
			expect((await family.go('/title/tv-502')).html).toContain('isn’t allowed to request this');
			expect((await family.post('/title/movie-501?/request', { title: 'movie-501' })).html).toContain('waiting for approval');
			expect(seerrState.requests).toMatchObject([{ status: 1, requestedBy: { id: 3 } }]);
		});

		it('approves so many seasons by itself, and the rest waits', async () => {
			await forSam({ movies: 'auto', movieMax: '1', shows: 'auto', seasonMax: '2', days: '7' });
			// Seerr has to hold everything back, or its own site would be a way around the limit.
			expect(has(sam().permissions, 128 | 256 | 512)).toBe(false);
			const ask = (season: string, id = '502') => family.post(`/title/tv-${id}?/request`, { title: `tv-${id}`, season });
			// Three seasons at once are over the limit, and use nothing of it.
			expect((await family.post('/title/tv-502?/request', { title: 'tv-502' })).html).toContain('more than can be approved automatically');
			expect(seerrState.requests.at(-1)).toMatchObject({ status: 1, seasons: [{}, {}, {}, {}] });
			seerrState.requests.pop();
			await reload();
			// At the same moment, so neither knows about the other.
			await Promise.all([ask('1'), ask('2'), ask('3')]);
			expect(seerrState.requests.filter((r) => r.type === 'tv').map((r) => r.status).sort()).toEqual([1, 2, 2]);
			expect((await ask('4')).html).toContain('more than can be approved automatically');
			expect((await family.post('/title/movie-503?/request', { title: 'movie-503' })).html).toContain('Requested and approved.');
			expect((await family.post('/title/movie-504?/request', { title: 'movie-504' })).html).toContain('more than can be approved automatically');
			const people = (await admin.go('/manage/people?who=u-family')).html;
			expect(people).toContain('1 of 1 movie and 2 of 2 seasons approved automatically in the last 7 days');
			expect(people).toContain('1 movie and 2 seasons in 7 days');
			expect((await admin.go('/manage/changes')).html).toContain('Got 1 season approved automatically');
			// A week later there is room again.
			sql('UPDATE approvals SET at = at - 8 * 86400000');
			expect((await admin.go('/manage/people?who=u-family')).html).toContain('0 of 1 movie and 0 of 2 seasons');
		});

		it('gives the room back when the request or the approval fails', async () => {
			sam().left = 0;
			expect((await family.post('/title/movie-9101?/request', { title: 'movie-9101' })).status).toBe(400);
			sam().left = 99;
			expect((await admin.go('/manage/people?who=u-family')).html).toContain('0 of 1 movie');
		});

		it('refuses rather than let someone past the rules', async () => {
			// Someone changed it in Seerr, and Seerr doesn't take the correction.
			sam().permissions |= 128;
			control.locked = true;
			const count = seerrState.requests.length;
			expect((await family.post('/title/movie-9101?/request', { title: 'movie-9101' })).status).toBe(400);
			expect(seerrState.requests.length).toBe(count);
			expect((await forSam({ movies: 'no', shows: 'no' })).html).toContain('Seerr didn’t take the change yet');
			control.locked = false;
		});

		it('covers everyone, except whoever has their own settings and admins', async () => {
			await forSam({ movies: 'auto', shows: 'ask' });
			await save({ id: 'everyone', movies: 'no', shows: 'auto', seasonMax: '0', apps: 'on' });
			const [d, s] = [dana().permissions, sam().permissions];
			expect([has(d, 32), has(d, 262_144), has(d, 524_288), has(d, 512), has(d, 256)]).toEqual([false, false, true, true, false]);
			expect([has(s, 32), has(s, 256), has(s, 512)]).toEqual([true, true, false]);
			expect(seerrState.users[0].permissions).toBe(2);
			// Someone Seerr itself trusts with requests can't be limited, and that is said.
			dana().permissions = 16;
			expect((await admin.go('/manage/people?who=u-friend')).html).toContain('They manage requests in Seerr');
			dana().permissions = d;
		});

		it('gives back what people had', async () => {
			await save({ id: 'u-family', rules: 'same' });
			await save({ id: 'everyone', ...SAME });
			expect(dana().permissions).toBe(32);
			expect(sam().permissions).toBe(32 | 128 | 1024 | 8_388_608 | 4_194_304);
		});

		it('is for admins only', async () => {
			expect((await family.post('/manage/people', { id: 'u-family', rules: 'own', ...SAME })).status).toBe(403);
			Object.assign(seerrState, kept);
			await reload();
		});
	});

	it('only takes notification addresses from real push services', async () => {
		const { v } = await as(PEOPLE.friend);
		const send = (endpoint: string) =>
			v.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint, keys: { p256dh: 'BPabcdefghijklmnop', auth: 'abcdefghijklmnop' } }) });
		expect((await send('http://192.168.1.1/admin')).status).toBe(400);
		expect((await send('https://fcm.googleapis.com.evil.example/x')).status).toBe(400);
		expect((await send('https://fcm.googleapis.com/fcm/send/x')).status).toBe(200);
		sql("DELETE FROM pushes");
	});

	it('tells only the person who asked, once, and stays quiet about old requests', async () => {
		const file = join(app.config, 'pushed.txt');
		writeFileSync(file, '');
		const pushed = () => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { path: string; body: string });
		// The app looks for finished requests as it starts.
		const restart = async () => {
			await app.stop();
			await app.start({ PUSH_FILE: file, NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` });
			await new Promise((r) => setTimeout(r, 400));
		};
		const phone = createECDH('prime256v1');
		phone.generateKeys();
		const auth = randomBytes(16);
		for (const [who, path] of [[PEOPLE.friend, 'dana'], [PEOPLE.family, 'sam']] as const) {
			const { v } = await as(who);
			const body = JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${path}`, keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
			expect((await v.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(200);
		}
		sql("DELETE FROM ready");
		sql("DELETE FROM settings WHERE name = 'ready_seeded'");
		await restart();
		expect(pushed()).toEqual([]);
		const { v } = await as(PEOPLE.friend);
		await v.post('/title/movie-504?/request', { title: 'movie-504' });
		Object.assign(seerrState.requests.at(-1)!, { status: 5 }).media.status = 5;
		const here = LIBRARY['1'].items;
		LIBRARY['1'].items = [...here, { ...here[0], ratingKey: '150', title: 'Harlan’s Crossing', Guid: [{ id: 'tmdb://504' }] }];
		await restart();
		await expect.poll(() => pushed().length, { timeout: 5000 }).toBe(1);
		await restart();
		LIBRARY['1'].items = here;
		expect(pushed().map((p) => p.path)).toEqual(['/fcm/send/dana']);
		const message = ece.decrypt(Buffer.from(pushed()[0].body, 'base64'), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') });
		expect(JSON.parse(String(message))).toEqual({ title: 'Harlan’s Crossing', body: 'It’s ready to watch.', url: '/title/movie-504' });
		sql("DELETE FROM pushes");
	});

	it('takes reports of problems, tells admins, and tells the person once it is fixed', async () => {
		const file = join(app.config, 'pushed.txt');
		writeFileSync(file, '');
		const phone = createECDH('prime256v1');
		phone.generateKeys();
		const auth = randomBytes(16);
		const pushed = () => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
			const p = JSON.parse(l) as { path: string; body: string };
			return { to: p.path.split('/').at(-1), ...JSON.parse(String(ece.decrypt(Buffer.from(p.body, 'base64'), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') }))) };
		});
		const [dana, admin] = [(await as(PEOPLE.friend)).v, (await as(PEOPLE.admin)).v];
		for (const [v, path] of [[dana, 'dana'], [admin, 'alex']] as const) {
			const body = JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${path}`, keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
			await v.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
		}
		const tell = (key: string, fields: Record<string, string>) => dana.post(`/title/${key}?/report`, fields);
		expect((await dana.go('/title/201')).html).toContain('Report a problem');
		// Not in the library, or not for this person.
		expect((await dana.go('/title/tv-502')).html).not.toContain('Report a problem');
		for (const [key, fields] of [['999', { what: 'play' }], ['tv-502', { what: 'play' }], ['201', { what: 'no' }], ['201', { what: 'other' }], ['201', { what: 'play', episode: '3' }], ['201', { what: 'play', season: '-1' }]] as [string, Record<string, string>][])
			expect((await tell(key, fields)).status).toBeGreaterThanOrEqual(400);
		const said = { what: 'sound', season: '1', episode: '3', note: 'It is in <b>French</b>' };
		expect((await tell('201', said)).html).toContain('Thank you. It was passed on');
		expect((await tell('201', said)).html).toContain('You already reported this');
		await tell('201', { what: 'picture' });
		expect((await dana.go('/title/201')).html).toContain('You reported a problem');
		await until(async () => pushed().length === 2);
		expect(pushed()[0]).toEqual({ to: 'alex', title: 'Kitchen Rivals, season 1, episode 3', body: 'Dana Friend: Wrong language or bad sound', url: '/activity' });

		// At the top of Home, for admins. Putting it aside keeps it in Activity, and a later one shows up again.
		const home = async (v: Visitor) => (await v.go('/')).html;
		expect(await home(dana)).not.toContain('problems reported');
		expect(await home(admin)).toMatch(/2 problems reported[^]*The picture looks bad[^]*Wrong language or bad sound/);
		const newest = (await home(admin)).match(/action="\?\/aside"[^]*?value="(\d+)"/)![1];
		for (const action of ['aside', 'fixed']) expect((await dana.post(`/?/${action}`, { id: newest })).status).toBe(403);
		expect((await admin.post('/?/aside', { id: 'x' })).status).toBe(400);
		await admin.post('/?/aside', { id: newest });
		expect(await home(admin)).not.toContain('problems reported');
		await tell('201', { what: 'subtitles' });
		const later = await home(admin);
		expect(later).toMatch(/Someone reported a problem[^]*Subtitles are missing[^]*See all 3 in Activity/);
		expect((await admin.post('/?/fixed', { id: later.match(/action="\?\/fixed"[^]*?value="(\d+)"/)![1] })).html).toContain('hears about it');
		expect(await home(admin)).not.toContain('Someone reported a problem');
		await until(async () => pushed().length === 4);
		writeFileSync(file, '');

		const list = await admin.go('/activity');
		expect(list.html).toContain('Reported by people');
		expect(list.html).toContain('Wrong language or bad sound: “It is in &lt;b>French&lt;/b>”');
		expect(list.html).toMatch(/aria-label="\d+ need attention"/);
		expect((await dana.post('/activity?/report', { id: '1', do: 'fixed' })).status).toBe(403);
		const [first, second] = [...list.html.matchAll(/name="id" value="(\d+)"/g)].map((m) => m[1]);
		await admin.post('/activity?/report', { id: first, do: 'fixed' });
		await admin.post('/activity?/report', { id: second, do: 'remove' });
		expect((await admin.post('/activity?/report', { id: second, do: 'fixed' })).status).toBe(400);
		await until(async () => pushed().length === 1);
		expect(pushed()[0]).toMatchObject({ to: 'dana', body: 'The problem you reported is fixed.', url: '/title/201' });
		expect((await admin.go('/activity')).html).not.toContain('Reported by people');
		expect((await admin.go('/manage/changes')).html).toContain('Fixed the problem Dana Friend reported with Kitchen Rivals, season 1, episode 3');
		// Nobody can fill the list by themselves.
		for (let i = 1; i <= 10; i++) expect((await tell('201', { what: 'play', season: '1', episode: String(i) })).status).toBe(200);
		expect((await tell('201', { what: 'play', season: '1', episode: '11' })).status).toBe(400);
		sql('DELETE FROM reports');
		sql('DELETE FROM pushes');
	});

	it('serves outside pictures itself, and nothing else', async () => {
		const { v } = await as(PEOPLE.friend);
		expect((await v.go('/img/new/poster/harp.jpg')).headers.get('content-type')).toBe('image/jpeg');
		expect((await v.go('/img/new/poster/..%2F..%2Fx.jpg')).status).toBe(404);
	});

	it('shows the cast with photos from TMDB, or else from Plex, and never fetches another address', async () => {
		const { v } = await as(PEOPLE.friend);
		const photoOf = (html: string, name: string) => html.match(new RegExp(`name:"${name}",role:"[^"]*",photo:"([^"]*)"`))?.[1];
		const outside = (await v.go('/title/movie-501')).html;
		expect(photoOf(outside, 'Ruth Hallam')).toBe('/img/new/face/ruth.jpg');
		const own = (await v.go('/title/101')).html;
		expect(photoOf(own, 'Mara Ellison')).toBe('/img/new/face/mara.jpg');
		expect(photoOf(own, 'Priya Nair')).toBe('');
		const tom = photoOf(own, 'Tom Adeyemi')!;
		expect(tom).toMatch(/^\/img\/face\//);
		for (const at of ['/img/new/face/mara.jpg', tom]) expect((await v.go(at)).headers.get('content-type'), at).toBe('image/jpeg');
		expect(control.lastImage).toBe('https://people.example.com/tom.jpg');
		// Plex can take addresses from .nfo files, so nobody can read them. They stay the same, so browsers can keep the photo.
		const at = tom.slice('/img/face/'.length);
		expect(Buffer.from(at, 'base64url').toString('latin1')).not.toMatch(/http|example|tom/);
		expect(own).not.toContain('people.example.com');
		expect(photoOf((await v.go('/title/101')).html, 'Tom Adeyemi')).toBe(tom);
		const changed = Buffer.from(at, 'base64url');
		changed[changed.length - 5] ^= 1;
		const other = Buffer.from('http://192.168.1.1/admin').toString('base64url');
		const asked = control.counts.image;
		for (const wrong of [`/img/face/${changed.toString('base64url')}`, tom.slice(0, -1), tom.slice(0, 40), '/img/face/x', `/img/face/${other}`, '/img/101/face']) expect((await v.go(wrong)).status, wrong).toBe(404);
		expect(control.counts.image).toBe(asked);
		const stranger = await new Visitor(app.url).go(tom);
		expect(stranger.status).toBe(401);
		resetSeerr();
	});
});

describe('app icons', () => {
	it('shows the icon of each app, but never the one of a sign-in page', async () => {
		const admin = (await as(PEOPLE.admin)).v;
		const save = (name: string, url: string, extra: Record<string, string | Blob> = {}) => admin.post('/manage/apps?/save', { id: '0', name, url, who: 'everyone', ...extra });
		const icon = async (v: Visitor, name: string) => {
			const { html } = await v.go('/apps');
			const tile = html.split('class="tile ').find((t) => new RegExp(`<strong[^>]*>${name}<`).test(t))!;
			return tile.match(/<img src="([^"]+)"/)?.[1].replace('&amp;', '&') ?? '';
		};
		const width = async (v: Visitor, path: string) => Buffer.from(await (await fetch(app.url + path, { headers: { cookie: [...v.cookies].map(([k, c]) => `${k}=${c}`).join('; ') } })).arrayBuffer()).readUInt32BE(16);

		expect((await save('Albums', `${services.apps}/photos/`)).html).toContain('Added Albums.');
		await save('Drive', `${services.apps}/moved/`);
		await save('Small', `${services.apps}/tiny/`);
		expect((await save('Vault', `${services.apps}/vault/`)).html).toContain('behind a sign-in page');

		const friend = (await as(PEOPLE.friend)).v;
		expect(await width(friend, await icon(friend, 'Albums'))).toBe(180);
		expect(await width(friend, await icon(friend, 'Drive'))).toBe(192);
		expect(await icon(friend, 'Small')).toMatch(/&small$/);
		expect(await icon(friend, 'Vault')).toBe('');

		const { html } = await admin.go('/manage/apps');
		// It knows Immich by what the site calls itself, and Vault is nothing it knows.
		const id = (name: string) => appId(html, name);
		expect((await admin.go(`/manage/apps?app=${id('Drive')}`)).html).toContain('The Immich app, picked by itself');
		expect((await admin.go(`/manage/apps?app=${id('Vault')}`)).html).not.toContain('picked by itself');
		const drive = { id: id('Drive'), name: 'Drive', url: `${services.apps}/moved/`, who: 'everyone' };
		const phoneApps = async () => (await friend.go('/settings/device')).html.match(/natives:\[[^\]]*\]/)![0].split('immich').length - 1;
		const known = await phoneApps();
		await admin.post('/manage/apps?/save', { ...drive, native: 'web' });
		expect(await phoneApps()).toBe(known - 1);
		await admin.post('/manage/apps?/save', drive);
		expect(await phoneApps()).toBe(known);
		const vault = { id: id('Vault'), name: 'Vault', url: `${services.apps}/vault/`, who: 'everyone' };
		// By another address, by a file, and back.
		expect((await admin.post('/manage/apps?/save', { ...vault, iconFrom: `${services.apps}/photos/touch.png` })).html).toContain('Saved.');
		expect(await width(friend, await icon(friend, 'Vault'))).toBe(180);
		expect((await admin.post('/manage/apps?/save', { ...vault, icon: new File(['<html>'], 'x.png') })).status).toBe(400);
		await admin.post('/manage/apps?/save', { ...vault, icon: new File([new Uint8Array(png(300))], 'x.png') });
		expect(await width(friend, await icon(friend, 'Vault'))).toBe(300);
		expect((await admin.post('/manage/apps?/save', { ...vault, iconBack: 'on' })).html).toContain('behind a sign-in page');
		expect(await icon(friend, 'Vault')).toBe('');

		// A site that is down keeps its icon, and only people who may open the app get it.
		site.down = true;
		await admin.post('/manage/apps?/icon', { id: id('Albums') });
		site.down = false;
		const path = await icon(friend, 'Albums');
		expect(await width(friend, path)).toBe(180);
		await admin.post('/manage/apps?/save', { id: id('Albums'), name: 'Albums', url: `${services.apps}/photos/`, who: 'some', seen: 'role:admin' });
		expect((await friend.go(path)).status).toBe(404);
		expect((await friend.go('/img/app/nonsense')).status).toBe(404);
		for (const name of ['Albums', 'Drive', 'Small', 'Vault']) await admin.post('/manage/apps?/remove', { id: id(name) });
		expect((await admin.go(path)).status).toBe(404);
	});
});

describe('rows from other apps', () => {
	const apps: Record<string, string> = {};
	const save = async (v: Visitor, id: 'opendvr', app: string) => v.post('/manage?/save', { id, url: services[id], key: KEYS[id], app });

	it('shows them to the people who may open the app', async () => {
		const admin = (await as(PEOPLE.admin)).v;
		for (const [name, group] of [['TV recordings', 'arrhouse-family']]) {
			await admin.post('/manage/apps?/save', { id: '0', name, url: `https://${name.split(' ')[0].toLowerCase()}.example.com/`, who: 'some', seen: 'role:admin', groups: group });
			const { html } = await admin.go('/manage?app=opendvr');
			apps[name] = html.match(new RegExp(`<option value="(\\d+)"[^>]*>${name}`))![1];
		}
		const tryKey = async (key: string) => (await admin.post('/manage?/test', { id: 'opendvr', url: services.opendvr, key })).html;
		// Each refusal says something else, because each needs something else.
		expect(await tryKey('nope')).toContain('Those start with odvr_');
		expect(await tryKey('odvr_old')).toContain('doesn’t accept this token');
		home.dvrOnly = '192.0.2.10';
		expect(await tryKey(KEYS.opendvr)).toMatch(/The token is fine[^<]*requests from 192\.0\.2\.10 are not allowed/);
		home.dvrOnly = '';
		expect((await admin.post('/manage?/test', { id: 'opendvr', url: services.apps, key: KEYS.opendvr })).html).toContain('It sent us to another page');
		expect((await save(admin, 'opendvr', '0')).html).toContain('Saved. Connected. Found 6 recordings.');
		// Without an app nobody sees the row, because it isn't known who may.
		expect((await admin.go('/')).html).not.toContain('/img/tv/');
		await save(admin, 'opendvr', apps['TV recordings']);

		const family = (await as(PEOPLE.family)).v;
		await until(async () => (await family.go('/')).html.includes('/img/tv/r1'));
		const { html } = await family.go('/');
		// Recording is for whoever has that right, so only they get the way there.
		expect(html).not.toContain('href="/activity/tv"');
		expect((await admin.go('/')).html).toMatch(/<a [^>]*href="\/activity\/tv"[^>]*>Recorded from TV/);
		expect(html).not.toContain(KEYS.opendvr);
		expect(html).toContain('On until 9:00 PM · Harbour TV');
		expect(html).toContain('Last night · 30 min');
		expect(html).toContain('https://tv.example.com/recordings/r2');
		expect(html).toMatch(/\w+day · 2 recordings/);
		expect(html).not.toContain('Broken Tape');
		expect((await family.go('/img/tv/r2')).headers.get('content-type')).toBe('image/jpeg');
		// Hiding the app hides its row.
		await family.post('/apps?/arrange', { groups: '[]', away: apps['TV recordings'] });
		expect((await family.go('/')).html).not.toContain('/img/tv/');

		const friend = (await as(PEOPLE.friend)).v;
		const theirs = (await friend.go('/')).html;
		expect(theirs).not.toContain('/img/tv/');
		expect((await friend.go('/img/tv/r2')).status).toBe(404);
	});

	it('records and cancels for admins, and never touches a finished recording', async () => {
		const at = '/activity/tv';
		const admin = (await as(PEOPLE.admin)).v;
		const act = (action: string, fields: Record<string, string>) => admin.post(`${at}?/${action}`, fields);
		const { v } = await as(PEOPLE.friend);
		expect((await v.go(at)).status).toBe(403);
		expect((await v.post(`${at}?/cancel`, { id: 'u2' })).status).toBe(403);
		home.asked = [];
		const page = (await admin.go(at)).html;
		expect(page).toContain('The Big Game');
		expect(page).toContain('No tuner is free then');
		expect(page).toContain('Part of a series');

		const found = (await admin.go(`${at}?q=signal+station`)).html;
		// What is called that comes before what only mentions it.
		expect(found.indexOf('The lighthouse goes dark')).toBeLessThan(found.indexOf('With the cast of'));
		const airing = found.match(/channel:"9\.1",airing:(\d+)/)![1];
		expect(found).not.toContain('copy-protected');
		expect((await act('record', { channel: '7.1', airing })).html).toContain('is copy-protected');
		expect((await act('record', { channel: '9.1', airing })).html).toContain('Signal Station will be recorded.');
		// It answers that all is well when there is no tuner too.
		home.dvrTuner = false;
		expect((await act('record', { channel: '5.1', airing: found.match(/channel:"5\.1",airing:(\d+)/)![1] })).html).toContain('No tuner is free then, so Evening Talk will probably not be recorded.');
		home.dvrTuner = true;
		expect((await act('record', { channel: '9.1', airing: '5' })).html).toContain('no programme on 9.1 at that time');
		expect((await act('record', { channel: '9.1', airing: 'x' })).status).toBe(400);
		expect((await admin.go(`${at}?q=signal+station`)).html).toMatch(/channel:"9\.1",[^}]*planned:true/);
		expect((await act('series', { title: 'Signal Station', series: 'S77' })).html).toContain('Every new episode of Signal Station will be recorded.');
		expect((await act('series', { title: 'signal station', series: '' })).html).toContain('already recorded');
		expect(home.passes.at(-1)).toMatchObject({ title: 'Signal Station', seriesId: 'S77', newOnly: true });

		// r2 is finished, so cancelling it would delete its file. u1 would come straight back, and u4 is about to finish.
		for (const id of ['r2', 'u1', 'u4', 'nope', '..', '../rules/p1']) expect((await act('cancel', { id })).status).toBe(400);
		expect(home.asked.filter((a) => a.startsWith('DELETE'))).toEqual([]);
		expect((await act('cancel', { id: 'u2' })).html).toContain('Lantern Row won’t be recorded.');
		expect((await act('cancel', { id: 'u3' })).html).toContain('The Big Game stopped recording');
		expect((await act('stop', { id: 'p1' })).html).toContain('What was already recorded stays.');
		expect(home.asked.filter((a) => a.startsWith('DELETE'))).toEqual(['DELETE /api/dvr/recordings/u2', 'DELETE /api/dvr/recordings/u3', 'DELETE /api/dvr/rules/p1']);
		expect((await admin.go('/manage/changes')).html).toContain('Stopped recording the series Harbour News');
	});

});

describe('what was watched', () => {
	const save = (v: Visitor, key = KEYS.tautulli, action = 'save') => v.post(`/manage?/${action}`, { id: 'tautulli', url: services.tautulli, key });
	const row = (html: string) => html.match(/>Popular here<[^]*?<\/section>/)?.[0] ?? '';
	const watched = async (v: Visitor, who: string) => {
		const r = await v.go(`/manage/people/watched?who=${who}`);
		return { status: r.status, body: r.status < 300 || r.status === 502 ? JSON.parse(r.html) : null };
	};

	it('says what is wrong with a connection', async () => {
		const { v } = await as(PEOPLE.admin);
		expect((await save(v, 'nope', 'test')).html).toContain('did not accept the key');
		plays.old = true;
		expect((await save(v, undefined, 'test')).html).toContain('Update it to version 2.18');
		plays.old = false;
		plays.server = 'elsewhere';
		expect((await save(v, undefined, 'test')).html).toContain('follows another Plex server, House.');
		plays.server = 'machine1';
		expect((await v.go('/manage/people')).html).toContain('history:false');
	});

	it('shows everyone what is popular in their libraries, but nothing that only one person watched', async () => {
		const hit = (rating_key: string, users_watched: number, extra: object = {}) => ({ rating_key, users_watched, total_plays: 9, live: 0, title: 'x', ...extra });
		plays.movies = [hit('101', 3), hit('102', 2), hit('103', 1), hit('99999', 5)];
		plays.shows = [hit('999', 4, { grandparent_rating_key: '201' }), hit('998', 2, { grandparent_rating_key: '202' })];
		const admin = (await as(PEOPLE.admin)).v;
		expect((await save(admin)).html).toContain('Saved. Connected. It follows House.');
		await until(async () => row((await admin.go('/')).html) !== '');
		const keys = async (v: Visitor) => [...new Set([...row((await v.go('/')).html).matchAll(/\/title\/(\d+)/g)].map((m) => m[1]))];
		expect(await keys(admin)).toEqual(['201', '101', '102', '202']);
		const friend = (await as(PEOPLE.friend)).v;
		expect(await keys(friend)).toEqual(['201', '101', '102', '202']);
		// Sam only has the shows, and two are too few for a row.
		const family = (await as(PEOPLE.family)).v;
		expect(await keys(family)).toEqual([]);
		expect((await friend.go('/')).html).not.toMatch(/users_watched|Somebody Else/);
	});

	it('suggests titles like the ones someone watched, newest first, without what the server has', async () => {
		const own = async (v: Visitor) => {
			const html = (await v.go('/')).html;
			// Both rows arrive after the page. This one doesn't share a title with the other.
			return [...new Set([...html.matchAll(/key:"((?:movie|tv)-6\d+)"/g)].map((m) => m[1]))];
		};
		const friend = (await as(PEOPLE.friend)).v;
		// Dana watched two titles, so the newest of the library fills in. 604 is badly liked, 605 is there under its name, 504 isn't out.
		expect(await own(friend)).toEqual(['tv-610', 'movie-601', 'movie-603', 'tv-611', 'movie-602']);
		expect((await friend.go('/')).html).not.toMatch(/because you|watched The Long Tide/i);
		// Someone else's watching stays out of it.
		expect(seerrState.alike).toContain('movie-9101');
		// Turned off, it isn't even asked for.
		await friend.post('/settings/home?/order', { order: 'movies,-forYou,-popular', for: 'me' });
		const html = (await friend.go('/')).html;
		expect(await own(friend)).toEqual([]);
		expect(html).toContain('New movies');
		expect((await friend.go('/settings/home')).html.match(/aria-label="Show [^"]+" checked/g)).toHaveLength(9);
		await friend.post('/settings/home?/order', { for: 'reset' });
	});

	it('tells only admins what someone watched', async () => {
		const { v } = await as(PEOPLE.friend);
		expect((await watched(v, 'u-friend')).status).toBe(403);
		expect((await v.go('/manage/title/101?get=watched')).status).toBe(403);
		// Somebody who may manage people isn't an admin yet.
		sql("UPDATE users SET parts = 'people' WHERE id = 'u-friend'");
		expect((await watched(v, 'u-friend')).status).toBe(403);
		expect((await v.go('/manage/people')).html).not.toContain('Invite to Plex');
		expect((await v.go('/manage/people/libraries')).status).toBe(403);
		expect((await v.post('/manage/people', { id: 'invite', who: 'new@example.com', library: '71' })).status).toBe(403);
		sql("UPDATE users SET parts = '' WHERE id = 'u-friend'");

		const admin = (await as(PEOPLE.admin)).v;
		for (const p of plays.history) p.user_id = 5;
		const seen = await watched(admin, 'u-friend');
		expect(seen.body.list).toEqual([{ title: 'Maple Street', note: 'S2 E4 · 1 day ago · stopped at 40%' }, { title: 'The Lighthouse Keeper', note: '3 days ago' }]);
		expect(JSON.stringify(seen)).not.toMatch(/203\.0\.113|Somebody Else/);
		expect((await watched(admin, 'u-nobody')).status).toBe(404);
		const about = async (key: string) => JSON.parse((await admin.go(`/manage/title/${key}?get=watched`)).html).watched;
		expect(await about('101')).toBe('Last watched 3 days ago · 1 play in all');
		expect(await about('201')).toBe('Last watched 1 day ago · 1 play in all');
		expect(await about('102')).toContain('no record');
		expect(await about('movie-501')).toBe('');

		// Without Tautulli only its own parts are missing.
		control.down.tautulli = true;
		expect((await watched(admin, 'u-friend')).body.message).toBe('Tautulli isn’t answering right now.');
		expect((await admin.go('/')).status).toBe(200);
		expect((await admin.go('/manage/people')).status).toBe(200);
		control.down.tautulli = false;
		await admin.post('/manage?/remove', { id: 'tautulli' });
		await until(async () => row((await admin.go('/')).html) === '');
	});
});

describe('activity', () => {
	let admin: Visitor;
	const at = '/activity';
	/** The row about one title, up to the next one. */
	const row = (html: string, title: string) => html.split('<article').find((r) => r.includes(title)) ?? '';
	const see = async () => visible((await admin.go(at)).html);
	const act = async (action: string, id: string, what = '') => admin.post(`${at}?/${action}`, { id, do: what });

	beforeAll(async () => {
		resetWork();
		admin = (await as(PEOPLE.admin)).v;
		// Without them, the page works with what Sonarr and Radarr say.
		const before = await see();
		expect(before).toContain('Connect SABnzbd');
		for (const id of ['sabnzbd', 'prunerrxt'] as const) {
			expect((await admin.post('/manage?/test', { id, url: services[id], key: 'nope' })).html).toContain('did not accept the key');
			expect((await admin.post('/manage?/save', { id, url: services[id], key: KEYS[id] })).html).toContain('Saved. Connected');
		}
	});
	beforeEach(() => void resetWork());

	it('says in words what is going on', async () => {
		const html = await see();
		for (const key of Object.values(KEYS)) expect(html).not.toContain(key);
		expect(html).toContain('38 MB per second');
		expect(row(html, 'The Harp Maker')).toContain('About 12 minutes left · 5.1 of 8.4 GB · for Dana');
		expect(row(html, 'Harlan’s Crossing')).toContain('Next up · 6.2 GB');
		expect(row(html, 'Kitchen Rivals, season 2, episode 5')).toContain('Waiting · 1.9 GB');
		expect(row(html, 'Kitchen Rivals, season 2, episode 6')).toContain('About 26 hours left · 1.0 of 2.0 GB');
		expect(row(html, 'manual.2025')).toContain('Waiting');
		expect(row(html, 'Hard Water')).toContain('The copy was damaged.');
		// One download with two episodes is one row.
		expect(row(html, 'Tin Whistle, season 1, episodes 1 to 2')).toContain('Sonarr can’t tell from the name which episode this is.');
		expect(html.match(/<h3[^>]*>Tin Whistle/g)).toHaveLength(1);
		expect(html).toContain('Movies and shows have 212 GB left');
		expect(row(html, 'The Long Tide')).toMatch(/<strong[^>]*>Dana<\/strong> · Living room TV · 41 minutes left/);
		expect(row(html, 'Little Foxes, season 1, episode 3')).toMatch(/<strong[^>]*>Sam<\/strong> · iPhone · paused/);
		expect(row(html, 'North of Nowhere')).toContain('Leaves in 5 days · last watched 14 months ago · 22 GB');
		expect(row(html, 'Low Orbit')).toContain('Leaves in 9 days · never watched · 11 GB');
		expect(html).toContain('Copper Canyon, season 1, episode 2');
		expect(html).not.toContain('Only Unmonitored');
	});

	it('stops one stream with a message, and says when Plex refuses', async () => {
		const stop = (v: Visitor, body: unknown, type = 'application/json') => v.go('/manage/streams', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });
		const { v } = await as(PEOPLE.friend);
		expect((await stop(v, { id: '1', message: 'x' })).status).toBe(403);
		for (const [body, type] of [[{ id: 1, message: 'x' }], [{ id: '1' }], [{ id: '1', message: 'x' }, 'text/plain']] as [object, string?][]) expect((await stop(admin, body, type)).status).toBe(400);
		control.plexPass = false;
		expect((await stop(admin, { id: '1', message: 'x' })).html).toContain('usually needs Plex Pass');
		control.plexPass = true;
		expect((await stop(admin, { id: '77', message: 'x' })).html).toContain('already ended');
		expect((await stop(admin, { id: '2', message: ' The server needs\n a break & more ' })).html).toContain('Plex is stopping it for Sam');
		expect(work.stopped).toEqual(['b: The server needs a break & more']);
		expect(work.streams.map((s) => s.sessionKey)).toEqual(['1']);
		expect((await admin.go('/manage/changes')).html).toContain('Stopped Little Foxes, season 1, episode 3 for Sam');
	});

	it('tells admins how each stream plays, and nobody else', async () => {
		type Now = { list: { title: string; warn: string; facts: { name: string; value: string }[] }[]; error: string };
		const now = async () => JSON.parse((await admin.go('/streams')).html) as Now;
		Object.assign(work.streams[1].Player, { state: 'playing' });
		await new Promise((r) => setTimeout(r, 3100));
		// The place arrives a moment after the stream.
		await until(async () => JSON.stringify(await now()).includes('Near '));
		const { list } = await now();
		const [film, episode] = list.map((s) => Object.fromEntries(s.facts.map((f) => [f.name, f.value])));
		expect(film).toEqual({ Playing: 'Direct play', Video: '4K HEVC HDR', Audio: 'Dolby Digital Plus 5.1', Device: 'Plex for LG · webOS', Connection: 'At home · 24 Mbps', Location: 'LAN - 192.168.1.50' });
		expect(episode).toEqual({
			Playing: 'Transcoding · on the graphics chip · 0.7× speed', Video: '1080p HEVC → 720p H.264', Audio: 'TrueHD 7.1 → AAC stereo',
			Subtitles: 'English · burned into the picture', Device: 'Plex for iOS', Connection: 'Away from home · 4.2 Mbps', Location: 'Near Besançon, Doubs, France · 203.0.113.9'
		});
		expect(list.map((s) => s.warn !== '')).toEqual([false, true]);
		expect(JSON.stringify(list)).not.toMatch(/198\.51|192\.168\.1\.1\b/);
		// Addresses can come with a port, or be hidden by a proxy in front of Plex.
		const about = async (player: object) => {
			Object.assign(work.streams[1].Player, player);
			await new Promise((done) => setTimeout(done, 3100));
			return (await now()).list[1].facts.filter((f) => /Conn|Loc/.test(f.name)).map((f) => f.value);
		};
		expect((await about({ remotePublicAddress: '203.0.113.9:32400' }))[1]).toContain('203.0.113.9');
		expect(await about({ remotePublicAddress: undefined, address: '192.168.1.60' })).toEqual(['4.2 Mbps', 'LAN - 192.168.1.60']);
		expect(await about({ address: '127.0.0.1' })).toEqual(['Away from home · 4.2 Mbps']);
		work.streams = [];
		await new Promise((r) => setTimeout(r, 3100));
		expect(await now()).toMatchObject({ list: [], error: '' });
	}, 25_000);

	it('shows everyone what is playing, without who, where and on whose device', async () => {
		type Seen = { list: { id: string; title: string; who: string; note: string; canStop: boolean; href: string; facts: { name: string; value: string }[] }[]; error: string; attention?: number };
		const seen = async (v: Visitor) => JSON.parse((await v.go('/streams')).html) as Seen;
		expect((await fetch(`${app.url}/streams`, { redirect: 'manual' })).status).toBe(303);
		await new Promise((r) => setTimeout(r, 300));
		// Something that isn't in the library, such as live TV, has a name of its own that says nothing about who may see it.
		work.streams.unshift({ ...work.streams[0], sessionKey: '9', ratingKey: '999', title: 'Not in the library' });
		const friend = (await as(PEOPLE.friend)).v;
		const { list, ...rest } = await seen(friend);
		expect(rest).toEqual({ error: '', capacity: null });
		expect(list.map((s) => [s.id, s.title, s.who, s.note, s.canStop])).toEqual([['0', 'The Long Tide', '', '41 minutes left', false], ['1', 'Little Foxes, season 1, episode 3', '', 'paused', false]]);
		expect(Object.fromEntries(list[0].facts.map((f) => [f.name, f.value]))).toEqual({ Playing: 'Direct play', Video: '4K HEVC HDR', Audio: 'Dolby Digital Plus 5.1', Device: 'Plex for LG · webOS', Connection: '24 Mbps' });
		expect(list[1].facts.find((f) => f.name === 'Connection')?.value).toBe('4.2 Mbps');
		const SECRET = /Dana|"Sam|Living room|iPhone|[Hh]ome|Location|LAN|Near|198\.51|203\.0|192\.168|sessionKey/;
		expect(JSON.stringify(list)).not.toMatch(SECRET);
		expect(JSON.stringify(await seen(admin))).toMatch(SECRET);
		expect((await seen(admin)).list).toHaveLength(3);
		expect((await seen(admin)).attention).toBeGreaterThan(0);
		// Someone with fewer libraries doesn't hear of the movie, not even in the count.
		const family = (await as({ ...PEOPLE.family, sub: 'u-half', email: 'sam.plex@example.com' })).v;
		expect((await seen(family)).list.map((s) => s.title)).toEqual(['Little Foxes, season 1, episode 3']);
		expect((await family.go('/')).html).toMatch(/streams:\s*true/);
		// Without numbers, only admins read what the episode is called.
		const foxes = work.streams.at(-1)!;
		const { parentIndex, index } = foxes;
		Object.assign(foxes, { parentIndex: undefined, index: undefined });
		await expect.poll(async () => (await seen(family)).list.map((s) => s.title), { timeout: 5000 }).toEqual(['Little Foxes']);
		expect((await seen(admin)).list.map((s) => s.title)).toContain('Little Foxes, The Den');
		Object.assign(foxes, { parentIndex, index });
		// And someone without an account in Plex hears of nothing.
		expect((await seen((await as(PEOPLE.family)).v)).list).toEqual([]);
		expect((await friend.go('/manage/streams', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: '1', message: '' }) })).status).toBe(403);
		control.down.plex = true;
		await new Promise((r) => setTimeout(r, 300));
		expect(await seen(friend)).toEqual({ list: [], error: '', capacity: null });
		expect((await seen(admin)).error).not.toBe('');
		control.down.plex = false;
		await new Promise((r) => setTimeout(r, 400));
	});

	it('pauses, moves and removes downloads', async () => {
		expect((await act('all', '', 'pause')).html).toContain('All downloads are paused.');
		expect(work.paused).toBe(true);
		expect(await see()).toContain('Resume all');
		await act('all', '', 'resume');
		await act('download', 'sab-SABnzbd_nzo_harp', 'pause');
		expect(work.slots[0].status).toBe('Paused');
		expect(row(await see(), 'Harlan’s Crossing')).not.toContain('Next up');
		await act('download', 'sab-SABnzbd_nzo_harp', 'resume');
		expect((await act('download', 'sab-SABnzbd_nzo_kitchen', 'up')).html).toContain('Kitchen Rivals, season 2, episode 5 moved up.');
		expect(work.slots.map((s) => s.nzo_id.split('_').at(-1))).toEqual(['harp', 'kitchen', 'harlan', 'manual']);
		// Radarr removes what it knows, and only what nobody else knows goes to SABnzbd directly.
		await act('download', 'sab-SABnzbd_nzo_harlan', 'remove');
		await act('download', 'sab-SABnzbd_nzo_manual', 'remove');
		await act('download', 'sonarr-8', 'remove');
		expect(work.slots.map((s) => s.nzo_id.split('_').at(-1))).toEqual(['harp', 'kitchen']);
		expect(work.rows.radarr.map((r) => r.id)).toEqual([1, 3]);
		expect(work.blocked).toEqual([]);
		expect((await act('download', 'sab-SABnzbd_nzo_harlan', 'remove')).html).toContain('isn’t on the list anymore');
		expect((await act('download', 'sab-SABnzbd_nzo_harp', 'explode')).status).toBe(400);
		expect((await admin.go('/manage/changes')).html).toContain('Removed the download of Harlan’s Crossing');
	});

	it('fixes a failed download', async () => {
		expect((await act('fix', 'radarr-3', 'again')).html).toContain('Looking for another copy of Hard Water.');
		expect(work.blocked).toEqual([3]);
		expect(work.commands).toEqual([{ name: 'MoviesSearch', movieIds: [23] }]);
		expect((await act('fix', 'radarr-3', 'again')).status).toBe(400);
		expect(work.commands).toHaveLength(1);
	});

	it('says what came and what should have come, and gets another release', async () => {
		const [tin] = work.rows.sonarr;
		const stuck = (id: number, message: string, more: object) => ({ size: 2e9, sizeleft: 0, status: 'completed', trackedDownloadStatus: 'warning', trackedDownloadState: 'importBlocked', downloadId: `other-${id}`, id, statusMessages: [{ title: 'inside.mkv', messages: [message] }], ...more });
		const SHOW = 'Tin.Whistle.and.the.Sample.S01E01.Another.Story.1080p.WEB-DL-GRP';
		const FILM = 'The.Harp.Maker.Returns.2024.1080p.WEB-DL-GRP';
		const byId = (what: string) => `Found matching ${what} via grab history, but release was matched to ${what} by ID.`;
		const { movieId, movie } = work.rows.radarr[0];
		work.rows.sonarr = [
			stuck(60, byId('series'), { ...tin, id: 60, downloadId: 'other-60', title: SHOW, trackedDownloadState: 'importBlocked', statusMessages: [{ title: SHOW, messages: [byId('series')] }] }),
			stuck(61, `Episode 1x02 was not found in the grabbed release: ${SHOW}`, { seriesId: 12, series: work.rows.sonarr[2].series, episode: work.rows.sonarr[2].episode, title: 'Kitchen.Rivals.S02E05-GRP' }),
			stuck(62, 'Unknown Series', { title: 'who.knows.S01E01' })
		];
		work.rows.radarr = [
			stuck(70, byId('movie'), { movieId, movie, title: FILM }),
			stuck(71, 'Not an upgrade for existing movie file. Existing quality: Bluray-1080p. New Quality WEBDL-720p.', { movieId: 22, movie: { id: 22, title: 'Harlan’s Crossing', year: 2025 }, title: 'x' }),
			stuck(72, 'Not enough free space', { movieId: 23, movie: { id: 23, title: 'Hard Water', year: 2025 }, title: 'y' })
		];
		await new Promise((r) => setTimeout(r, 3100));
		const html = await see();
		const show = row(html, 'Tin Whistle, season 1, episode 1');
		expect(show).toMatch(/The name of this release doesn’t match the name of the show in Sonarr[^]*Got[^]*and\.the\.Sample[^]*Expected[^]*Tin Whistle, season 1, episode 1: Part 1[^]*What Sonarr said[^]*via grab history[^]*Complete import[^]*Pick the right show[^]*Get another release[^]*Delete download/);
		expect(show).not.toContain('>File<');
		const inside = row(html, 'Kitchen Rivals, season 2, episode 5');
		expect(inside).toMatch(/The files inside aren’t what this release should hold[^]*>File<[^]*inside\.mkv/);
		const film = row(html, 'The Harp Maker');
		expect(film).toMatch(/the name of the movie in Radarr[^]*The\.Harp\.Maker\.Returns[^]*The Harp Maker \(2025\)/);
		expect(row(html, 'Harlan’s Crossing')).toMatch(/just as good, or better[^]*WEBDL-720p[^]*Better than Bluray-1080p/);
		// Another one can't be looked for when nobody knows what it is, and wouldn't help when the disk is full.
		for (const name of ['who.knows.S01E01', 'Hard Water']) {
			expect(row(html, name)).toContain('Delete download');
			expect(row(html, name)).not.toContain('Get another release');
		}

		expect((await act('fix', 'sonarr-60', 'again')).html).toContain('Looking for another copy of Tin Whistle, season 1, episode 1.');
		await act('fix', 'radarr-70', 'again');
		expect(work.blocked).toEqual([60, 70]);
		expect(work.commands).toEqual([{ name: 'EpisodeSearch', episodeIds: [31] }, { name: 'MoviesSearch', movieIds: [movieId] }]);
		// Deleting only the download doesn't rule the release out.
		expect((await act('fix', 'sonarr-61', 'remove')).html).toContain('The download of Kitchen Rivals, season 2, episode 5 was removed.');
		expect(work.blocked).toHaveLength(2);
		expect(work.rows.sonarr.map((r) => r.id)).toEqual([62]);
	});

	it('says when a name only looks wrong, and never when it could be something else', async () => {
		const [tin] = work.rows.sonarr;
		const { movieId, movie } = work.rows.radarr[0];
		const blocked = (id: number, what: string, title: string, more: object) => ({ ...tin, id, downloadId: `alarm-${id}`, title, trackedDownloadState: 'importBlocked', statusMessages: [{ title, messages: [`Found matching ${what} via grab history, but release was matched to ${what} by ID.`] }], ...more });
		const LOOKS = 'This looks like the right';
		work.others = [{ title: 'Tin Whistle', tvdbId: 777 }, { title: 'Tin Whistle: The Harbour Years', tvdbId: 9 }, { title: 'The Harp Maker Returns', tmdbId: 9 }];
		work.rows.sonarr = [
			blocked(80, 'series', 'Tin.Whistle.and.the.Silver.Tune.2023.S01E01.1080p.WEB-DL-GRP', {}),
			blocked(81, 'series', 'Blikken.Fluit.S01E01.Part.1.1080p.WEB-DL-GRP', {}),
			blocked(82, 'series', 'Tin.Whistle.The.Harbour.Years.S01E01.1080p.WEB-DL-GRP', {}),
			blocked(83, 'series', 'Tin.Whistle.and.the.Silver.Tune.2009.S01E01.1080p.WEB-DL-GRP', {}),
			blocked(84, 'series', 'Tin.Whistle.and.the.Silver.Tune.S01E01.1080p.WEB-DL-GRP', { statusMessages: [{ title: 'x', messages: ['matched to series by ID', 'Not enough free space'] }] }),
			blocked(85, 'series', 'Tin.Whistle.and.the.Silver.Tune.S01E01.720p.WEB-DL-GRP', { statusMessages: [{ title: 'Tin.Whistle.S05E09.mkv', messages: ['matched to series by ID'] }] }),
			blocked(86, 'series', 'Tin.Whistle.and.the.Silver.Tune.S01E01.2160p.WEB-DL-GRP', { statusMessages: [{ title: 'Tin.Whistle.and.the.Silver.Tune.S01E01.2160p.WEB-DL-GRP.mkv', messages: ['matched to series by ID'] }] })
		];
		work.rows.radarr = [
			blocked(90, 'movie', 'The.Harp.Maker.A.Winters.Tale.2025.1080p.BluRay-GRP', { movieId, movie, episode: undefined, series: undefined }),
			blocked(91, 'movie', 'The.Harp.Maker.Returns.2025.1080p.BluRay-GRP', { movieId, movie, episode: undefined, series: undefined })
		];
		await new Promise((r) => setTimeout(r, 3100));
		const html = visible(await see());
		const of = (id: string) => html.split('<article').find((a) => a.includes(`value="${id}"`))!;
		expect(of('sonarr-80')).toContain(`${LOOKS} episode. The release just uses a longer name for the show.`);
		expect(of('sonarr-80')).toMatch(/class="btn pri[^"]*"[^>]*value="import"/);
		expect(of('sonarr-86')).toContain(LOOKS);
		expect(of('sonarr-81')).toContain(`${LOOKS} episode. The release just uses another name for the show.`);
		expect(of('radarr-90')).toContain(`${LOOKS} movie. The release just uses a longer name for it.`);
		for (const id of ['sonarr-82', 'sonarr-83', 'sonarr-84', 'sonarr-85', 'radarr-91']) {
			expect(of(id), id).not.toContain(LOOKS);
			expect(of(id), id).toMatch(/class="btn sec[^"]*"[^>]*value="import"/);
		}
		// Asked once for each name, and nothing happens by itself.
		const asked = work.looked.length;
		await see();
		expect(work.looked).toHaveLength(asked);
		expect(work.commands).toEqual([]);
	});

	it('adds a stuck download, by itself or with help', async () => {
		expect((await act('fix', 'sonarr-5', 'import')).html).toContain('It isn’t clear which episode this is.');
		const page = visible((await admin.go(`${at}/pick?id=sonarr-6`)).html);
		expect(page).toContain('Season 1, episode 2: Part 2');
		expect(page).toContain('tin.pt1.mkv');
		expect((await admin.go(`${at}/pick?id=sonarr-5&work=12`)).html).toContain('Season 2, episode 5: Part 5');
		// A file of another download, or an episode of another show, is left out.
		expect((await admin.post(`${at}/pick`, { id: 'sonarr-5', work: '11', path: '/etc/passwd', episodes: '31' })).html).toContain('Pick an episode for at least one file.');
		expect((await admin.post(`${at}/pick`, { id: 'sonarr-5', work: '11', path: '/downloads/tin/tin.pt2.mkv', episodes: '41' })).status).toBe(400);
		const done = await admin.post(`${at}/pick`, { id: 'sonarr-5', work: '11', path: '/downloads/tin/tin.pt2.mkv', episodes: '32' });
		expect(done.url).toBe(`${at}?added=1`);
		expect(work.commands).toMatchObject([{ name: 'ManualImport', files: [{ path: '/downloads/tin/tin.pt2.mkv', seriesId: 11, episodeIds: [32], downloadId: 'SABnzbd_nzo_tin' }] }]);
		work.parsed = true;
		// It never arrives, so after a while it can be tried again.
		await expect.poll(async () => row(await see(), 'Tin Whistle'), { timeout: 5000 }).toContain('The import didn’t finish.');
		await act('fix', 'sonarr-5', 'import');
		expect(work.commands[1]).toMatchObject({ files: [{ episodeIds: [32] }, { episodeIds: [31] }] });
	});

	it('keeps a title, and never deletes one', async () => {
		expect((await act('keep', '70')).html).toContain('North of Nowhere stays in the library.');
		await act('keep', 'ep-9');
		expect(work.kept).toEqual(['POST /api/library/70/protect', 'DELETE /api/queue/ep-9']);
		expect((await act('keep', '73')).status).toBe(400);
	});

	it('loses only the part whose service is down', async () => {
		control.down.sabnzbd = control.down.plex = control.down.prunerrxt = true;
		// The last answer is kept for a few seconds.
		await new Promise((r) => setTimeout(r, 3100));
		const html = await see();
		for (const name of ['SABnzbd', 'Plex', 'PrunerrXT']) expect(html).toContain(`${name} can’t be read. It answered with an error (500).`);
		expect(row(html, 'The Harp Maker')).toContain('About 12 minutes left');
		expect(html).toContain('The copy was damaged.');
	});

	it('clears everything that is stuck at once, and leaves what only waits', async () => {
		expect(await see()).not.toContain('Clear all stuck');
		work.rows.radarr.push({ ...work.rows.radarr[2], id: 90, movieId: undefined, movie: undefined, downloadId: 'SABnzbd_nzo_lost', title: 'lost.file' });
		await new Promise((r) => setTimeout(r, 3100));
		expect(await see()).toContain('Clear all stuck');
		expect((await act('stuck', '')).html).toContain('2 stuck downloads cleared. Looking for another copy of one.');
		expect(work.blocked).toEqual([3]);
		expect(work.commands).toEqual([{ name: 'MoviesSearch', movieIds: [23] }]);
		const after = await see();
		expect(after).not.toMatch(/lost\.file|Hard Water/);
		expect(after).toContain('Tin Whistle, season 1, episodes 1 to 2');
		expect((await act('stuck', '')).html).toContain('Nothing is stuck anymore');
	});
});

describe('managing a title', () => {
	let admin: Visitor;
	const see = async (path: string) => {
		const r = await admin.go(`/manage/title/${path}`);
		return { status: r.status, text: r.html, ...JSON.parse(r.html) };
	};
	const act = async (key: string, body: object) => {
		const r = await admin.go(`/manage/title/${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
		return { status: r.status, message: JSON.parse(r.html).message as string };
	};
	beforeAll(async () => void (admin = (await as(PEOPLE.admin)).v));
	beforeEach(() => (resetShelf(), resetWork()));

	it('is only there for admins', async () => {
		let seen = 0;
		for (const path of ['/title/101', '/title/201']) {
			expect((await admin.go(path)).html).toMatch(/aria-label="Manage [^"]+"/);
			for (const person of [PEOPLE.family, PEOPLE.friend]) {
				const { v, page } = await as(person, path);
				if (page.status === 200) seen++;
				expect(page.html).not.toMatch(/Manage|Sonarr|Radarr/);
				const key = path.split('/')[2];
				for (const get of ['', '?get=episodes&season=1', '?get=releases']) expect((await v.go(`/manage/title/${key}${get}`)).status).toBe(403);
				for (const body of [{ do: 'remove', id: 31, files: true }, { do: 'files' }, { do: 'search' }, { do: 'profile', profile: 6 }])
					expect((await v.go(`/manage/title/${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status).toBe(403);
			}
		}
		expect(seen).toBeGreaterThan(1);
		const stranger = new Visitor(app.url);
		await stranger.go('/manage/title/101', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"do":"remove","id":31,"files":true}' });
		// A form on another site can't do it either.
		expect((await admin.post('/manage/title/101', { do: 'remove', id: '31', files: 'true' })).status).toBe(415);
		expect(shelf.asked).toEqual([]);
		expect(work.commands).toEqual([]);
	});

	it('changes a movie', async () => {
		expect(await see('101')).toMatchObject({ id: 31, kind: 'movie', app: 'Radarr', monitored: true, profile: 4, copy: 'Bluray-1080p · 8.4 GB', files: 1, profiles: [{ id: 4, name: 'HD 1080p' }, { id: 6, name: 'Ultra HD 4K' }] });
		expect((await act('101', { do: 'profile', profile: 6 })).message).toContain('Ultra HD 4K');
		expect((await act('101', { do: 'profile', profile: 99 })).status).toBe(400);
		expect((await act('101', { do: 'monitor', on: false })).status).toBe(200);
		expect(await see('101')).toMatchObject({ profile: 6, monitored: false });
		expect(shelf.asked).toEqual(['radarr PUT /movie/editor {"movieIds":[31],"qualityProfileId":6}', 'radarr PUT /movie/editor {"movieIds":[31],"monitored":false}']);
		expect((await act('101', { do: 'search' })).message).toContain('Radarr is looking for The Long Tide');
		expect(work.commands).toEqual([{ name: 'MoviesSearch', movieIds: [31] }]);
	});

	it('changes a show, a season and an episode', async () => {
		const show = await see('201');
		expect(show).toMatchObject({ id: 12, kind: 'show', app: 'Sonarr', copy: '3 of 7 episodes · 6.0 GB', files: 3 });
		expect(show.seasons.map((s: { name: string }) => s.name)).toEqual(['Season 2', 'Season 1', 'Specials']);
		expect(show.downloads).toHaveLength(2);
		expect((await see('201?get=episodes&season=2')).episodes.map((e: { note: string }) => e.note)).toEqual(['Missing', 'Not out yet', 'Waiting to download', 'Not out yet']);
		expect((await see('201?get=episodes&season=1')).episodes[0]).toEqual({ id: 101, number: 1, title: 'The First Course', monitored: true, note: 'WEBDL-1080p · 2.0 GB', hasFile: true, airs: '2024-01-01T00:00:00Z', percent: null, file: { id: 501, name: '', about: '2.0 GB', quality: 0, qualityName: 'WEBDL-1080p', languages: [] } });

		await act('201', { do: 'monitor', on: false, season: 1 });
		// The rest of the show has to go back untouched.
		const sent = JSON.parse(shelf.asked[0].slice(shelf.asked[0].indexOf('{')));
		expect(shelf.asked[0]).toContain('sonarr PUT /series/12 ');
		expect(sent).toMatchObject({ id: 12, path: '/data/tv/kitchen', monitored: true, qualityProfileId: 4 });
		expect(sent.seasons.map((s: { monitored: boolean }) => s.monitored)).toEqual([false, false, true]);
		await act('201', { do: 'monitor', on: false, season: 2, episode: 202 });
		expect(shelf.asked[1]).toBe('sonarr PUT /episode/monitor {"episodeIds":[202],"monitored":false}');

		await act('201', { do: 'search' });
		await act('201', { do: 'search', season: 2 });
		await act('201', { do: 'search', season: 2, episode: 201 });
		// Only one season is monitored, and Sonarr looks season by season too.
		expect(work.commands).toEqual([{ name: 'SeasonSearch', seriesId: 12, seasonNumber: 2 }, { name: 'SeasonSearch', seriesId: 12, seasonNumber: 2 }, { name: 'EpisodeSearch', episodeIds: [201] }]);
		// Sonarr would take these and do nothing.
		expect((await act('201', { do: 'search', season: 0 })).message).toContain('Nothing in this season is monitored');
		expect((await act('201', { do: 'search', season: 2, episode: 101 })).status).toBe(400);
		expect((await act('201', { do: 'search', season: 7 })).status).toBe(400);
		expect(work.commands).toHaveLength(3);
	});

	it('lists downloads to pick from, and gets only one of those', async () => {
		const { list, releases, text } = await see('101?get=releases');
		expect(text).not.toMatch(/secret-indexer-key|good-copy/);
		expect(releases).toEqual([
			{ n: 1, name: 'Good.Copy.1080p.BluRay', quality: 'Bluray-1080p', rank: 0, hours: 960, age: '40 days', bytes: 9e9, size: '9.0 GB', indexer: 'Tide Tracker', language: 'English', seeders: 41, against: '' },
			{ n: 0, name: 'Big.Copy.2160p.WEB', quality: 'WEBDL-2160p', rank: 0, hours: 20, age: '20 hours', bytes: 22e9, size: '22 GB', indexer: 'Harbour Index', language: 'English', seeders: null, against: 'WEBDL-2160p is not wanted in profile' }
		]);
		expect((await act('201', { do: 'get', list, n: 1 })).message).toContain('Search again');
		expect((await act('101', { do: 'get', list, n: 9 })).message).toContain('Search again');
		expect((await act('101', { do: 'get', list, n: 1 })).message).toContain('The Long Tide is being downloaded');
		await see('201?get=releases&season=2');
		await see('201?get=releases&season=2&episode=201');
		expect((await see('201?get=releases')).status).toBe(400);
		expect(shelf.asked).toEqual(['radarr looked ?movieId=31', 'radarr POST /release {"guid":"good-copy","indexerId":5}', 'sonarr looked ?seriesId=12&seasonNumber=2', 'sonarr looked ?episodeId=201']);
	});

	it('deletes exactly what was asked, and nothing when that is unclear', async () => {
		for (const body of [{ do: 'remove' }, { do: 'remove', id: 31 }, { do: 'remove', id: 31, files: 'false' }, { do: 'remove', id: 99, files: false }, { do: 'files', season: 'x' }, { do: 'files', episode: 1 }]) expect((await act('101', body)).status).toBe(400);
		expect((await act('201', { do: 'files' })).status).toBe(400);
		expect((await act('201', { do: 'files', season: 2 })).message).toContain('no file');
		expect(shelf.asked).toEqual([]);

		expect((await act('201', { do: 'files', season: 1, episode: 102 })).message).toBe('1 file of Kitchen Rivals, season 1, episode 2 was deleted.');
		expect((await act('201', { do: 'files', season: 1 })).message).toBe('2 files of Kitchen Rivals, season 1 were deleted.');
		expect((await act('201', { do: 'remove', id: 12, files: false })).message).toContain('Its files are still there');
		await act('101', { do: 'files' });
		expect((await act('101', { do: 'files' })).status).toBe(400);
		await act('101', { do: 'remove', id: 31, files: true });
		// A series that is followed doesn't bring it back.
		const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
		expect(db.prepare('SELECT movie FROM followed_movies').all()).toContainEqual({ movie: 9101 });
		db.close();
		expect(shelf.asked.map((a) => a.trim())).toEqual([
			'sonarr DELETE /episodefile/bulk {"episodeFileIds":[502]}', 'sonarr DELETE /episodefile/bulk {"episodeFileIds":[501,503]}', 'sonarr DELETE /series/12?deleteFiles=false',
			'radarr DELETE /moviefile/310', 'radarr DELETE /movie/31?deleteFiles=true'
		]);
		expect((await see('101')).message).toContain('isn’t in Radarr');
	});

	it('replaces a bad copy, and never the same one again', async () => {
		expect((await act('101', { do: 'fix' })).message).toContain('The bad copy of The Long Tide is gone');
		expect(shelf.asked.map((a) => a.trim())).toEqual(['radarr DELETE /moviefile/310', 'radarr PUT /movie/editor {"movieIds":[31],"monitored":true}', 'radarr POST /history/failed/902']);
		expect(work.commands).toEqual([{ name: 'MoviesSearch', movieIds: [31] }]);
		resetShelf();
		// One file that holds two episodes: both get a new one.
		shelf.episodes[1].episodeFileId = 501;
		expect((await act('201', { do: 'fix', season: 1 })).status).toBe(400);
		expect((await act('201', { do: 'fix', season: 2, episode: 201 })).message).toContain('no file');
		expect((await act('201', { do: 'fix', season: 1, episode: 101, also: [102] })).status).toBe(200);
		expect(shelf.asked.map((a) => a.trim())).toEqual(['sonarr DELETE /episodefile/501', 'sonarr PUT /episode/monitor {"episodeIds":[101,102],"monitored":true}', expect.stringMatching(/^sonarr POST \/history\/failed\/91[01]$/)]);
		expect(work.commands.at(-1)).toEqual({ name: 'EpisodeSearch', episodeIds: [101, 102] });
	});

	it('deletes nothing when the bad copy can’t be ruled out', async () => {
		shelf.history = shelf.history.filter((h) => h.id !== 902);
		expect((await act('101', { do: 'fix' })).message).toContain('doesn’t know where this copy came from');
		// The newest file was added by hand, so an older download is not to blame.
		shelf.movie.movieFile = { ...shelf.movie.movieFile, id: 311 };
		expect((await act('101', { do: 'fix' })).status).toBe(400);
		expect((await act('201', { do: 'fix', season: 1, episode: 103 })).status).toBe(400);
		expect(shelf.asked).toEqual([]);
		expect(work.commands).toEqual([]);
	});

	it('steers the downloads of one title', async () => {
		const { downloads, problems } = await see('201');
		expect(problems).toEqual([]);
		expect(downloads.map((d: { title: string }) => d.title).sort()).toEqual(['Kitchen Rivals, season 2, episode 5', 'Kitchen Rivals, season 2, episode 6']);
		const one = downloads.find((d: { title: string }) => d.title.endsWith('5'));
		expect(one).toMatchObject({ canPause: true, canMove: true, canRetry: true });
		await act('201', { do: 'download', id: one.id, what: 'pause' });
		expect(work.slots.find((x) => `sab-${x.nzo_id}` === one.id)?.status).toBe('Paused');
		expect((await act('201', { do: 'download', id: one.id, what: 'explode' })).status).toBe(400);
		expect((await act('201', { do: 'download', id: one.id, what: 'again' })).message).toContain('Looking for another copy');
		expect(work.blocked).toEqual([7]);
		expect(work.commands).toEqual([{ name: 'EpisodeSearch', episodeIds: [41] }]);
		expect((await see('201')).downloads).toHaveLength(1);
		work.parsed = true;
		expect((await act('201', { do: 'download', id: 'sonarr-5', what: 'import' })).message).toContain('is being imported into the library.');
		expect(work.commands.at(-1)).toMatchObject({ name: 'ManualImport' });
	});

	it('protects a title from cleanup, or puts it on the list with a waiting time', async () => {
		const state = async (key: string) => (await see(`${key}?get=cleanup`)).cleanup;
		expect(await state('101')).toMatchObject({ state: 'free', fixed: false });
		expect((await act('101', { do: 'protect', on: true })).message).toContain('PrunerrXT never removes it');
		expect(await state('101')).toMatchObject({ state: 'protected', fixed: false });
		expect((await act('101', { do: 'leave', days: 7 })).message).toContain('It’s protected');
		await act('101', { do: 'protect', on: false });
		// Never at once, whatever is sent.
		for (const days of [0, 1.5, 366, -7, '7', undefined]) expect((await act('101', { do: 'leave', days })).status).toBe(400);
		expect((await act('201', { do: 'leave', days: 14 })).message).toBe('Kitchen Rivals is removed in 14 days, unless you change your mind.');
		expect(await state('201')).toEqual({ state: 'queued', note: 'PrunerrXT removes it in 14 days.', fixed: false, copy: '81' });
		await act('201', { do: 'stay' });
		expect((await act('201', { do: 'stay' })).status).toBe(400);
		expect(await state('201')).toMatchObject({ state: 'free' });
		expect(work.kept).toEqual(['POST /api/library/80/protect {"reason":"Protected by Alex Admin in Arrhouse"}', 'DELETE /api/library/80/protect', 'POST /api/library/81/mark-deletion {"gracePeriodDays":14}', 'DELETE /api/queue/81']);
		Object.assign(work.library[0], { isProtected: true, protectedByCollection: { title: 'Classics' } });
		expect(await state('101')).toMatchObject({ state: 'protected', fixed: true });
		work.library = [];
		expect(await state('101')).toBeNull();
		control.down.prunerrxt = true;
		expect((await see('101?get=cleanup')).status).toBe(400);
		expect((await see('101')).status).toBe(200);
		const { v } = await as(PEOPLE.friend);
		expect((await v.go('/manage/title/101?get=cleanup')).status).toBe(403);
		expect((await v.go('/manage/title/101', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"do":"leave","days":7}' })).status).toBe(403);
	});

	it('says why something was refused', async () => {
		shelf.refuse = 'Getting release from indexer failed: "too many" requests';
		expect(await act('101', { do: 'monitor', on: false })).toEqual({ status: 400, message: shelf.refuse });
		expect((await see('102')).message).toContain('isn’t in Radarr');
		expect((await see('nothing')).status).toBe(400);
	});
});

describe('home', () => {
	const headings = (html: string) => ['New movies', 'New episodes', 'Calendar'].map((t) => [t, wordsOf(html, '|').indexOf(`|${t}|`)] as const).sort((a, b) => a[1] - b[1]).map(([t]) => t);

	it('has a default order from the admin, and one of your own on top', async () => {
		const friend = (await as(PEOPLE.friend)).v;
		const admin = (await as(PEOPLE.admin)).v;
		expect(headings((await friend.go('/')).html)).toEqual(['New movies', 'New episodes', 'Calendar']);
		expect((await friend.post('/manage/home?/order', { order: 'week,movies' })).status).toBe(403);

		expect((await admin.post('/manage/home?/order', { order: 'week,episodes,nonsense,week,fav1.mt' })).html).toContain('People who chose their own order keep it');
		expect(headings((await friend.go('/')).html)).toEqual(['Calendar', 'New episodes', 'New movies']);
		await friend.post('/settings/home?/order', { order: 'episodes,movies,week', for: 'me' });
		expect(headings((await friend.go('/')).html)).toEqual(['New episodes', 'New movies', 'Calendar']);
		expect(headings((await admin.go('/')).html)).toEqual(['Calendar', 'New episodes', 'New movies']);
		await friend.post('/settings/home?/order', { order: '', for: 'reset' });
		expect(headings((await friend.go('/')).html)).toEqual(['Calendar', 'New episodes', 'New movies']);
		expect((await admin.go('/manage/changes')).html).toContain('Calendar, New episodes');
	});

	it('lists what is coming like a TV guide, and keeps the rest for the preview', async () => {
		const { page } = await as(PEOPLE.friend);
		const guide = wordsOf(page.html.slice(page.html.indexOf('href="/calendar"')), '|').replace(/\|[\s|]*/g, '|');
		expect(guide).toMatch(/\d+:\d\d [AP]M\|Harbour TV\|Kitchen Rivals\|S2 E4 · The Long Way Round\|/);
		// Two episodes on one evening are one line.
		expect(guide).toContain('Maple Street|S2 E4–5|');
		// Only a movie says what it is.
		expect(guide).not.toContain('TV series');
		// Only what is in the library can be watched already. Of the two episodes on Maple Street, one is still missing.
		expect(guide.match(/[^|]*\|S\d[^|]*\|[^|]*\|Ready to watch/g)).toEqual([expect.stringMatching(/^Kitchen Rivals\|S2 E4/)]);
		expect(page.html).toMatch(/title:"Kitchen Rivals"[^{}]*play:"[^"]*details\?key=%2Flibrary%2Fmetadata%2F201e0"/);
		expect(page.html).toMatch(/title:"Maple Street"[^{}]*play:""/);
		// A phone gets a row of all seven days, and one short line for each title.
		expect(page.html.match(/aria-pressed="(true|false)" aria-label="[^"]+ new"/g)).toHaveLength(7);
		expect(guide).toMatch(/\|\d+:\d\d [AP]M · Harbour TV · S2 E4\|/);
		// A release date has no time, and stays on its own day west of Greenwich.
		const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
		expect(guide).toContain(`${tomorrow}|Streaming release|Deep Field|Movie`);
		expect(page.html).toContain('Season 2, episode 4 · Season finale');
		expect(page.html).toContain('What happens in this episode of Kitchen Rivals.');
		expect(page.html).toContain('/img/new/backdrop/deep-wide.jpg');
		expect(page.html).not.toContain('Hidden Show');
	});
});

describe('search', () => {
	it('forgives accents, punctuation, spelling and half words', async () => {
		const { v } = await as(PEOPLE.friend);
		for (const q of ['amelie', 'AMÉLIE', 'harbor', 'harbour', 'amelie and the har', 'harb']) expect((await v.go('/search?q=' + encodeURIComponent(q))).html).toContain('href="/title/108"');
		expect((await v.go('/search?q=%25')).html).toContain('Nothing found for');
	});

	it('forgives typing mistakes, in the library and outside it', async () => {
		const { v } = await as(PEOPLE.friend);
		const get = async (q: string, more = '') => JSON.parse((await v.go(`/search/suggest?q=${encodeURIComponent(q)}${more}`)).html) as { key: string; near: boolean }[];
		const library = async (q: string) => (await get(q)).map((s) => s.key + (s.near ? '?' : ''));
		expect(await library('tide')).toEqual(['101']);
		expect((await library('midnigth bakery'))[0]).toBe('104?');
		expect((await library('bakrey midnight'))[0]).toBe('104?');
		expect((await library('papermoons'))[0]).toBe('107?');
		expect((await library('teh orchard'))[0]).toBe('103?');
		expect((await library('copper canyn'))[0]).toBe('205?');
		for (const q of ['zzzzzz', 'tx', 'qwerty bakery', '%']) expect(await library(q)).toEqual([]);
		// Sam may not see the movies, spelled right or wrong.
		const sam = (await as(PEOPLE.family)).v;
		expect(JSON.parse((await sam.go('/search/suggest?q=midnigth+bakery')).html)).toEqual([]);

		expect(await get('harp maker', '&more')).toMatchObject([{ key: 'movie-501', near: false, href: '/title/movie-501' }]);
		expect((await get('harp makre', '&more'))[0]).toMatchObject({ key: 'movie-501', near: true });
		// Not one of the well-known ones: found by leaving out the wrong word.
		expect((await get('old peir', '&more'))[0]).toMatchObject({ key: 'movie-602', near: true });
		const page = (await v.go('/search?q=midnigth')).html;
		expect(page).toContain('Midnight Bakery');
		expect((await fetch(app.url + '/search/suggest?q=tide', { redirect: 'manual' })).status).toBe(303);
	});

	it('answers quickly with a large library', async () => {
		const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
		db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000) INSERT INTO items SELECT 'x' || i, '1', 'movie', 'Filler ' || i, ' filler ' || i, 2000, '', '', 1, NULL, NULL, NULL, '', 0, '', '' FROM n");
		db.close();
		const { v } = await as(PEOPLE.friend);
		const start = performance.now();
		await v.go('/search?q=filler+199');
		expect(performance.now() - start).toBeLessThan(500);
		// Looking for typing mistakes goes through every title.
		await v.go('/search/suggest?q=warm');
		const again = performance.now();
		expect((await v.go('/search/suggest?q=filelr+midnigth')).html).toBe('[]');
		expect(performance.now() - again).toBeLessThan(300);
		const person = performance.now();
		expect((await v.go('/person/71')).status).toBe(200);
		expect(performance.now() - person).toBeLessThan(500);
		for (const at of ['/browse/new-movies?sort=title', '/browse/new-movies?q=filler&page=300', '/browse/popular']) {
			const begun = performance.now();
			expect((await v.go(at)).status).toBe(200);
			expect(performance.now() - begun, at).toBeLessThan(700);
		}
	});
});

describe('when something breaks', () => {
	it('still shows the library and pictures it already has when Plex is down', async () => {
		const { v } = await as(PEOPLE.friend);
		const picture = (await v.go('/')).html.match(/\/img\/102\/poster\?v=\w+/)![0];
		expect((await v.go(picture)).headers.get('content-type')).toBe('image/jpeg');
		const asked = control.counts.image;
		await v.go(picture);
		expect(control.counts.image).toBe(asked);
		control.down.plex = control.down.tv = true;
		expect((await v.go('/')).html).toContain('The Long Tide');
		expect((await v.go('/title/101')).status).toBe(200);
		expect((await v.go(picture)).status).toBe(200);
		control.down.plex = control.down.tv = false;
	});

	it('starts with Plex and authentik down, and keeps the library', async () => {
		control.down.plex = control.down.oidc = control.down.sonarr = true;
		const { v } = await (async () => {
			control.down.oidc = false;
			const r = await as(PEOPLE.admin);
			control.down.oidc = true;
			return r;
		})();
		await app.stop();
		await app.start();
		expect((await v.go('/')).html).toContain('The Long Tide');
		control.down.plex = control.down.oidc = control.down.sonarr = false;
	});
});

describe('appearance', () => {
	it('changes the name, colour and logo, and serves an SVG safely', async () => {
		const { v } = await as(PEOPLE.admin);
		const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], 'x.svg');
		const saved = await v.post('/manage/appearance?/save', { name: 'Casa', accent: '#8fd0c0', logo: svg });
		expect(saved.html).toContain('--acc: #8fd0c0');
		const src = saved.html.match(/\/logo\?v=\d+/)![0];
		const logo = await new Visitor(app.url).go(src);
		expect(logo.headers.get('content-type')).toBe('image/svg+xml');
		expect(logo.headers.get('content-security-policy')).toContain('sandbox');
		expect(JSON.parse((await v.go('/manifest.webmanifest')).html).name).toBe('Casa');
		expect((await v.post('/manage/appearance?/save', { name: 'Casa', accent: '#201010' })).status).toBe(400);
		expect((await v.post('/manage/appearance?/save', { name: 'Casa', accent: '#8fd0c0', logo: new File(['<html>'], 'x.png') })).status).toBe(400);
		expect((await v.go('/manage/changes')).html).toContain('Changed the appearance');

		// Without a logo and a name of its own, the site has those of the app.
		const back = await v.post('/manage/appearance?/restore', {});
		expect(back.html).toContain('src="/arrhouse.svg"');
		expect(back.html).toContain('rel="icon" href="/arrhouse-tab.svg"');
		expect(back.html).not.toContain('Use the original logo');
		for (const file of ['/arrhouse.svg', '/arrhouse-tab.svg']) expect((await fetch(app.url + file)).headers.get('content-type')).toBe('image/svg+xml');
		await v.post('/manage/appearance?/save', { name: '', accent: '#8fd0c0' });
		expect(JSON.parse((await v.go('/manifest.webmanifest')).html).name).toBe('Arrhouse');
		await v.post('/manage/appearance?/save', { name: 'Casa', accent: '#8fd0c0', logo: svg });
	});

	it('puts a picture of its own behind the sign-in page, for anyone to see, without what the camera wrote in it', async () => {
		const { v } = await as(PEOPLE.admin);
		const save = (background: File) => v.post('/manage/appearance?/save', { name: 'Casa', accent: '#8fd0c0', background });
		const stranger = new Visitor(app.url);
		expect((await stranger.go('/background')).status).toBe(404);
		const photo = await sharp({ create: { width: 3000, height: 1500, channels: 3, background: '#cc8844' } }).withExif({ IFD0: { Copyright: 'taken at home' } }).jpeg().toBuffer();
		expect(photo.includes('taken at home')).toBe(true);
		const src = (await save(new File([photo], 'p.jpg'))).html.match(/\/background\?v=\d+/)![0];
		const shown = Buffer.from(await (await fetch(app.url + src)).arrayBuffer());
		expect(await sharp(shown).metadata()).toMatchObject({ format: 'webp', width: 2560, height: 1280 });
		expect(shown.includes('taken at home')).toBe(false);
		// Nothing else is taken, and the one that was there stays.
		for (const bad of ['<svg xmlns="http://www.w3.org/2000/svg"/>', '<html>', '\x89PNG\r\n']) expect((await save(new File([bad], 'x.png'))).status).toBe(400);
		expect((await v.go('/manage/appearance')).html).toContain(src);

		const page = await v.go('/manage/appearance/preview');
		expect(page.html).toContain(src);
		expect(page.html).toContain('Welcome to Casa');
		expect(page.html).not.toContain('href="/activity"');
		expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
		expect((await v.go('/manage/appearance')).headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
		const friend = await as(PEOPLE.friend);
		expect((await friend.v.go('/manage/appearance/preview')).status).toBe(403);

		// The logo stays when only the background goes.
		const back = await v.post('/manage/appearance?/restore', { what: 'background' });
		expect(back.html).toContain('The original background is back.');
		expect(back.html).toMatch(/src="\/logo\?v=/);
		expect((await stranger.go('/background')).status).toBe(404);
	});

	it.runIf(process.platform === 'linux')('sends pictures in pieces, so many who never read them take little memory', async () => {
		const { v } = await as(PEOPLE.admin);
		const noise = await sharp(randomBytes(800 * 750 * 3), { raw: { width: 800, height: 750, channels: 3 } }).png().toBuffer();
		expect(noise.length).toBeGreaterThan(1_700_000);
		const page = await v.post('/manage/appearance?/save', { name: 'Casa', accent: '#8fd0c0', logo: new File([new Uint8Array(noise)], 'x.png') });
		const answer = await fetch(app.url + page.html.match(/\/logo\?v=\d+/)![0]);
		expect(answer.headers.get('content-length')).toBe(String(noise.length));
		expect(Buffer.from(await answer.arrayBuffer()).equals(noise)).toBe(true);
		const before = app.memory();
		const { hostname, port, host } = new URL(app.url);
		const all = Array.from({ length: 300 }, () => connect(Number(port), hostname).on('error', () => {}).pause());
		for (const s of all) s.write(`GET /logo HTTP/1.1\r\nhost: ${host}\r\n\r\n`);
		let most = 0;
		for (let i = 0; i < 20; i++) {
			await new Promise((r) => setTimeout(r, 100));
			most = Math.max(most, app.memory());
		}
		// Whole copies would be over 500 MB.
		expect(most - before).toBeLessThan(200);
		// Others are still served.
		expect((await fetch(`${app.url}/logo`).then((r) => r.arrayBuffer())).byteLength).toBe(noise.length);
		for (const s of all) s.destroy();
	});

	it('lets the line on the sign-in page be changed, or turned off', async () => {
		const { v } = await as(PEOPLE.admin);
		const save = async (fields: Record<string, string>) => expect((await v.post('/manage/appearance?/save', { name: 'Casa', accent: '#8fd0c0', ...fields })).status).toBe(200);
		const said = async () => JSON.parse((await new Visitor(app.url).go('/manifest.webmanifest')).html).description;
		const usual = 'Movies, shows and all your apps in one place.';
		expect(await said()).toBe(usual);
		await save({ line: 'on', tagline: '  Film night,\n every   night <b>! ' });
		expect(await said()).toBe('Film night, every night <b>!');
		expect((await v.go('/manage/appearance')).html).toContain('Film night, every night &lt;b>!');
		// Off keeps the words for later.
		await save({ tagline: 'Film night' });
		expect(await said()).toBeUndefined();
		expect((await v.go('/manage/appearance')).html).toContain('value="Film night"');
		await save({ line: 'on', tagline: 'x'.repeat(200) });
		expect(await said()).toHaveLength(100);
		await save({ line: 'on', tagline: '' });
		expect(await said()).toBe(usual);

		// The welcome has a switch of its own. Without it, screen readers still get a heading.
		const page = async () => (await v.go('/manage/appearance/preview')).html;
		expect(await page()).toMatch(/<h1 class="[^"]*hush[^"]*">Sign in to Casa</);
		expect(await page()).toContain(usual);
		await save({ line: 'on', welcome: 'on', tagline: '' });
		expect(await page()).toMatch(/<h1 class="(?![^"]*hush)[^"]*">Welcome to Casa</);
	});

	it('lets the posters lie and move differently, within limits', async () => {
		const { v } = await as(PEOPLE.admin);
		const save = async (fields: Record<string, string>) => (await v.post('/manage/appearance?/save', { name: 'Casa', accent: '#8fd0c0', ...fields })).status;
		const look = async () => (await v.go('/manage/appearance/preview')).html.match(/--angle: (-?\d+)deg; --depth: (\d+)deg; --speed: ([\d.]+)/)?.slice(1).join(' ');
		expect(await look()).toBe('-9 38 1');
		expect(await save({ wall: 'drawn', angle: '12', depth: '0', speed: '250' })).toBe(200);
		expect(await look()).toBe('12 0 2.5');
		// The ones from the library have their own, and saving the rest of the page changes neither.
		expect(await save({ wall: 'posters', angle: '-3', depth: '20', speed: '50' })).toBe(200);
		expect(await save({})).toBe(200);
		expect(await look()).toBe('12 0 2.5');
		for (const bad of [{ angle: '90' }, { depth: '-5' }, { speed: '0' }, { speed: '100;x' }]) expect(await save({ wall: 'drawn', angle: '0', depth: '0', speed: '100', ...bad })).toBe(400);
		expect(await save({ wall: 'drawn', angle: '-9', depth: '38', speed: '100' })).toBe(200);
		expect(await look()).toBe('-9 38 1');
	});
});

describe('as an app on a phone', () => {
	const size = async (path: string) => {
		const r = await fetch(app.url + path);
		expect(r.headers.get('content-type')).toBe('image/png');
		const png = Buffer.from(await r.arrayBuffer());
		return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
	};
	it('has an icon for every use, also when the logo can’t be drawn', async () => {
		// The logo saved above is an SVG without a size.
		const { icons, id, scope, start_url, display } = await (await fetch(app.url + '/manifest.webmanifest')).json();
		expect({ id, scope, start_url, display }).toEqual({ id: '/', scope: '/', start_url: '/', display: 'standalone' });
		expect(icons.map((i: { purpose: string; sizes: string }) => `${i.purpose} ${i.sizes}`)).toEqual(['any 192x192', 'any 512x512', 'maskable 192x192', 'maskable 512x512']);
		for (const i of icons) expect(await size(i.src)).toBe(i.sizes);
		expect((await fetch(app.url + '/app-icon/start-1x1.png')).status).toBe(404);
	});

	it('lets Chrome on Android find its own app', async () => {
		const { related_applications } = await (await fetch(app.url + '/manifest.webmanifest')).json();
		expect(related_applications).toEqual([{ platform: 'webapp', url: `${app.url}/manifest.webmanifest` }]);
	});

	it('gives an iPhone its icon and a start picture for its screen', async () => {
		const { v } = await as(PEOPLE.friend);
		const { html } = await v.go('/');
		expect(await size(html.match(/rel="apple-touch-icon" href="([^"]+)"/)![1])).toBe('180x180');
		const start = html.match(/device-width: 393px\) and \(device-height: 852px\)[^>]*href="([^"]+)"/)![1];
		expect(await size(start)).toBe('1179x2556');
	});

	it('makes an icon from an uploaded picture, and changes its address', async () => {
		const { v } = await as(PEOPLE.admin);
		const before = await (await fetch(app.url + '/manifest.webmanifest')).json();
		const logo = new File(['<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#ff0000"/></svg>'], 'x.svg');
		await v.post('/manage/appearance?/save', { name: 'Casa', accent: '#8fd0c0', logo });
		const after = await (await fetch(app.url + '/manifest.webmanifest')).json();
		expect(after.icons[0].src).not.toBe(before.icons[0].src);
		// It fills its whole picture, so the colour carries on to the edges.
		const { data } = await sharp(await (await fetch(app.url + after.icons[1].src)).arrayBuffer()).raw().toBuffer({ resolveWithObject: true });
		expect([...data.subarray(0, 3)]).toEqual([255, 0, 0]);
	});

	it('has a page for no connection that is about nobody', async () => {
		const page = await fetch(app.url + '/offline');
		expect(page.headers.get('x-home')).toBe('1');
		// Someone's own site isn't for search engines.
		expect(page.headers.get('x-robots-tag')).toBe('noindex');
		const html = await page.text();
		expect(html).toContain('Can’t reach Casa');
		expect(html).not.toMatch(/(src|href)="\//);
	});
});

it('never sends a service key to the browser', async () => {
	const { v } = await as(PEOPLE.admin);
	for (const path of ['/', '/search', '/title/101', '/title/201', '/apps', '/requests', '/title/movie-501', '/manage', '/auth/plex', '/manage/sign-in', '/manage/sign-in?edit=authentik', '/manage/people', '/manage?app=plex']) {
		const { html } = await v.go(path);
		for (const key of Object.values(KEYS)) expect(html).not.toContain(key);
	}
	expect(LIBRARY['1'].items.length).toBe(9);
});

// Last, because the app goes on knowing these requests.
it('tells admins that a request waits, and the person who asked what came of it, each once', async () => {
	const file = join(app.config, 'pushed.txt');
	writeFileSync(file, '');
	await app.stop();
	await app.start({ PUSH_FILE: file, NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` });
	const phone = createECDH('prime256v1');
	phone.generateKeys();
	const auth = randomBytes(16);
	const pushed = () => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => {
		const p = JSON.parse(l) as { path: string; body: string };
		return { to: p.path.split('/').at(-1), ...JSON.parse(String(ece.decrypt(Buffer.from(p.body, 'base64'), { version: 'aes128gcm', privateKey: phone, authSecret: auth.toString('base64url') }))) };
	});
	const news = async (n: number) => {
		await until(async () => pushed().length >= n);
		// And nothing more after that.
		await new Promise((r) => setTimeout(r, 200));
		const all = pushed().sort((a, b) => a.to.localeCompare(b.to));
		writeFileSync(file, '');
		return all;
	};
	const kept = { users: seerrState.users, media: seerrState.media, requests: seerrState.requests };
	seerrState.users = structuredClone(kept.users);
	seerrState.users[0].email = PEOPLE.admin.email;
	Object.assign(seerrState.users[1], { left: 99 });
	seerrState.requests = [];
	// Numbers that no request had before.
	seerrState.next = 1000;
	seerrState.media = [];
	const [dana, admin] = [(await as(PEOPLE.friend)).v, (await as(PEOPLE.admin)).v];
	for (const [v, path] of [[dana, 'dana'], [admin, 'alex']] as const) {
		const body = JSON.stringify({ endpoint: `https://fcm.googleapis.com/fcm/send/${path}`, keys: { p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') } });
		await v.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
	}
	const ask = async (title: string, more: Record<string, string> = {}, v = dana) => {
		expect((await v.post(`/title/${title}?/request`, { title, ...more })).status).toBe(200);
		return seerrState.requests.at(-1)!;
	};
	const first = await ask('movie-501');
	expect(await news(1)).toEqual([{ to: 'alex', title: 'The Harp Maker', body: 'Dana asked for it. It’s waiting for your approval.', url: '/requests' }]);
	await admin.post('/requests?/decide', { id: String(first.id), choice: 'approve' });
	expect(await news(1)).toEqual([{ to: 'dana', title: 'The Harp Maker', body: 'Your request was approved. You’ll hear when it’s ready to watch.', url: '/title/movie-501' }]);
	// Changed in Seerr itself, and seen at the next look, which another request brings about.
	const second = await ask('tv-502', { season: '1' });
	expect((await news(1))[0]).toMatchObject({ to: 'alex', title: 'Harbourmouth', body: 'Dana asked for season 1. It’s waiting for your approval.' });
	second.status = 3;
	await ask('movie-503');
	expect((await news(2)).map((p) => [p.to, p.title, p.body])).toEqual([['alex', 'Hard Water', expect.any(String)], ['dana', 'Harbourmouth', 'Your request was declined.']]);
	// Back and forth isn't news again.
	first.status = 1;
	await admin.post('/requests?/decide', { id: String(first.id), choice: 'approve' });
	expect(await news(0)).toEqual([]);
	// Approved right away, by Seerr or by the rules here: whoever asked was just told.
	seerrState.users[1].permissions = 32 | 128;
	await ask('movie-504');
	expect(await news(0)).toEqual([]);
	seerrState.users[1].permissions = 32;
	await admin.post('/manage/people', { id: 'u-friend', rules: 'own', apps: 'on', movies: 'auto', shows: 'auto', movieMax: '9', seasonMax: '9', days: '7' });
	await ask('movie-9101');
	expect(seerrState.requests.at(-1)!.status).toBe(2);
	expect(await news(0)).toEqual([]);
	await admin.post('/manage/people', { id: 'u-friend', rules: 'usual' });
	// An admin's own request is for the others.
	seerrState.users[0].permissions = 32;
	await ask('movie-602', {}, admin);
	expect(await news(0)).toEqual([]);
	// The key works as this account, so it has to see everything again.
	seerrState.users[0].permissions = 2;
	// What is there when this arrives with an update stays quiet, and only what comes after it is told.
	seerrState.users[1].permissions = 32;
	await ask('movie-603');
	await news(1);
	await app.stop();
	sql('DELETE FROM news');
	sql("DELETE FROM settings WHERE name = 'news_from'");
	// The disk of the pretend Radarr is almost full, and that is told once there is a device.
	sql(`UPDATE users SET alerts = '{"disk":false}' WHERE alerts = ''`);
	await app.start({ PUSH_FILE: file, NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` });
	await dana.go('/requests');
	expect(await news(0)).toEqual([]);
	await ask('movie-9102');
	expect((await news(1)).map((p) => p.to)).toEqual(['alex']);
	// Another Seerr has other requests under the same numbers. A list of the first one that arrives after the change says nothing about them.
	const other = createServer(async (req, res) => {
		const answer = await fetch(services.seerr + req.url, { headers: { 'x-api-key': KEYS.seerr } });
		let body = await answer.text();
		if (req.url!.startsWith('/api/v1/request?')) {
			await new Promise((r) => setTimeout(r, 500));
			body = JSON.stringify({ results: (JSON.parse(body) as { results: object[] }).results.map((r) => ({ ...r, status: 1 })) });
		}
		res.writeHead(answer.status, { 'content-type': 'application/json' }).end(body);
	});
	await new Promise<void>((r) => other.listen(0, '127.0.0.1', r));
	const connect = async (url: string) => expect((await admin.post('/manage?/save', { id: 'seerr', url, key: KEYS.seerr })).html).toContain('Saved. Connected');
	const slow = `http://127.0.0.1:${(other.address() as { port: number }).port}`;
	await connect(slow);
	await new Promise((r) => setTimeout(r, 1500));
	// This starts a reading, which is still going on when the address changes.
	await connect(slow);
	await connect(services.seerr);
	await new Promise((r) => setTimeout(r, 2000));
	other.close();
	expect(await news(0)).toEqual([]);
	// The next reading only brings what is new.
	await ask('movie-601');
	expect((await news(1)).map((p) => [p.to, p.title])).toEqual([['alex', 'Glass Weather']]);
	Object.assign(seerrState, kept);
	sql('DELETE FROM pushes');
}, 40_000);
