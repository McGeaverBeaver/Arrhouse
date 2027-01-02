import { DatabaseSync } from 'node:sqlite';
import { createECDH, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, resetShelf, resetWork, shelf, startStandIns, work, type Persona } from './stand-ins.ts';

/** What a role lets people do: each right opens its own part and nothing else, on the server too. */
const RIGHTS = ['movies', 'shows', 'downloads', 'requests', 'reports', 'tv', 'analytics'];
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
const json = (v: Visitor, path: string, body: object) => v.go(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const saved = () => JSON.parse(sql("SELECT value FROM settings WHERE name = 'roles'")[0].value) as { id: string; name: string; rights?: string[] }[];

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, TMDB_IMAGE_URL: services.seerr, OWNER: PEOPLE.admin.email, PUSH_FILE: 'x', NODE_OPTIONS: `--import=${join(import.meta.dirname, 'push-catcher.mjs')}` }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr', 'sonarr', 'radarr', 'sabnzbd', 'opendvr', 'prunerrxt'] as const) await local.post('/manage?/save', { id, url: services[id], key: KEYS[id] });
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

/** What each right opens. Everything here has to be refused to whoever lacks the right. The ids don't exist, so what is let through changes nothing. */
const DOORS: Record<string, (v: Visitor) => Promise<{ status: number }>> = {
	'movies: library': (v) => v.go('/library?kind=movie'),
	'movies: ids': (v) => v.go('/library/ids?kind=movie'),
	'movies: new': (v) => v.go('/library/new?kind=movie&q=paper'),
	'movies: folders': (v) => v.go('/library/new?kind=movie&folders'),
	'movies: title': (v) => v.go('/manage/title/radarr-31'),
	'movies: title by its page': (v) => v.go('/manage/title/101'),
	'movies: title outside': (v) => v.go('/manage/title/movie-9101'),
	'movies: choices': (v) => v.go('/manage/title/radarr-31?get=choices'),
	'movies: files on the disk': (v) => v.go('/manage/title/radarr-31?get=strays'),
	'movies: past': (v) => v.go('/manage/title/radarr-31?get=past'),
	'movies: change': (v) => json(v, '/manage/title/radarr-31', { do: 'remove', id: 999, files: true }),
	'movies: several': (v) => json(v, '/library/change', { kind: 'movie', ids: [999], titles: ['x'], do: 'remove', files: true }),
	'movies: add': (v) => v.post('/library?/add', { kind: 'movie', id: '999' }),
	'shows: library': (v) => v.go('/library?kind=tv'),
	'shows: ids': (v) => v.go('/library/ids?kind=tv'),
	'shows: new': (v) => v.go('/library/new?kind=tv&other&q=paper'),
	'shows: title': (v) => v.go('/manage/title/sonarr-12'),
	'shows: title by its page': (v) => v.go('/manage/title/201'),
	'shows: episodes': (v) => v.go('/manage/title/sonarr-12?get=episodes&season=1'),
	'shows: several episodes': (v) => json(v, '/manage/title/sonarr-12', { do: 'many', episodes: [999], what: 'files' }),
	'shows: change': (v) => json(v, '/manage/title/sonarr-12', { do: 'remove', id: 999, files: true }),
	'shows: several': (v) => json(v, '/library/change', { kind: 'tv', ids: [999], titles: ['x'], do: 'remove', files: true }),
	'shows: add': (v) => v.post('/library?/add', { kind: 'tv', id: '999' }),
	'downloads: one': (v) => v.post('/activity?/download', { id: 'gone-1', do: 'remove' }),
	'downloads: problem': (v) => v.post('/activity?/fix', { id: 'gone-1', do: 'remove' }),
	'downloads: pick': (v) => v.go('/activity/pick?id=gone-1'),
	'downloads: import': (v) => v.post('/activity/pick', { id: 'gone-1', work: '1' }),
	'requests: decide': (v) => v.post('/requests?/decide', { id: '999', choice: 'no' }),
	'reports: close': (v) => v.post('/activity?/report', { id: '999', do: 'fixed' }),
	'reports: fixed at home': (v) => v.post('/?/fixed', { id: '999' }),
	'reports: aside': (v) => v.post('/?/aside', { id: 'x' }),
	'tv: page': (v) => v.go('/activity/tv'),
	'tv: record': (v) => v.post('/activity/tv?/record', { channel: '', airing: '' }),
	'movies: follow a series': (v) => v.post('/series/70?/follow', { on: 'on' }),
	'tv: decide': (v) => v.post('/requests?/decideTv', { id: '999', choice: 'no' }),
	'tv: cancel': (v) => v.post('/activity/tv?/cancel', { id: '' }),
	'analytics: page': (v) => v.go('/activity/analytics'),
	'analytics: numbers': (v) => v.go('/activity/analytics/__data.json'),
	'nobody: pause all': (v) => v.post('/activity?/all', { do: 'nothing' }),
	'nobody: keep': (v) => v.post('/activity?/keep', { id: 'gone' }),
	'nobody: connections': (v) => v.go('/manage'),
	'nobody: people': (v) => v.go('/manage/people'),
	'nobody: roles': (v) => v.go('/manage/people/roles'),
	'nobody: save a role': (v) => v.post(`${at}save`, { id: role, name: 'Mine', rights: '1', right: RIGHTS }),
	'nobody: apps': (v) => v.go('/manage/apps'),
	'nobody: sign-in': (v) => v.go('/manage/sign-in'),
	'nobody: appearance': (v) => v.go('/manage/appearance'),
	'nobody: default home page': (v) => v.go('/manage/home'),
	'nobody: changes': (v) => v.go('/manage/changes'),
	'nobody: backup': (v) => v.go('/manage/backup'),
	'nobody: version': (v) => v.go('/manage/version')
};

it('opens only what each right is for', async () => {
	const sets = [[], ['movies'], ['shows'], ['movies', 'downloads'], ['shows', 'downloads'], ['requests'], ['reports'], ['tv'], ['analytics'], RIGHTS];
	for (const rights of sets) {
		expect((await saveRole(rights)).status, rights.join()).toBe(200);
		for (const [name, knock] of Object.entries(DOORS)) {
			const { status } = await knock(crew);
			expect(status === 403 ? 'closed' : 'open', `${name} with ${rights.join() || 'nothing'}`).toBe(rights.includes(name.split(':')[0]) ? 'open' : 'closed');
		}
		expect((await crew.go('/activity')).status, rights.join()).toBe(rights.some((r) => ['downloads', 'requests', 'reports'].includes(r)) ? 200 : 403);
	}
	// Nothing was changed by any of it, and somebody else with no such role gets nothing.
	expect(shelf.asked.filter((a) => !a.includes(' looked '))).toEqual([]);
	for (const [name, knock] of Object.entries(DOORS)) expect((await knock(friend)).status, name).toBe(403);
});

it('shows a media manager their own kind of titles and downloads, and no more', async () => {
	await saveRole(['movies', 'downloads']);
	const home = (await crew.go('/')).html;
	expect(home).toContain('href="/library"');
	expect(home).toContain('href="/activity"');
	expect((await crew.go('/library')).html).not.toContain('kind=tv');
	const page = (await crew.go('/activity')).html;
	expect(page).toContain('The Harp Maker');
	expect(page).toContain('Hard Water');
	for (const other of ['Tin Whistle', 'Kitchen Rivals', 'manual', 'Pause all', 'Watching now', 'Living room TV', 'Library cleanup', 'Low Orbit', 'Sonarr']) expect(page, other).not.toContain(other);
	expect(JSON.parse((await crew.go('/streams')).html).attention).toBe(1);

	// Shows are out of reach by their number as well, and so is what belongs to no title.
	const before = work.rows.sonarr.length;
	for (const [action, id] of [['fix', 'sonarr-5'], ['download', 'sonarr-7'], ['download', 'sonarr-8'], ['download', 'sabnzbd-SABnzbd_nzo_kitchen'], ['download', 'sabnzbd-SABnzbd_nzo_manual'], ['download', 'sab-SABnzbd_nzo_manual']]) expect((await crew.post(`/activity?/${action}`, { id, do: 'remove' })).status, id).toBe(400);
	expect(wordsOf((await crew.go('/activity/pick?id=sonarr-5')).html)).toContain('That one isn’t on the list anymore.');
	expect((await crew.post('/activity/pick', { id: 'sonarr-5', work: '11' })).status).toBe(400);
	expect([work.rows.sonarr.length, work.slots.length]).toEqual([before, 4]);
	// One of theirs, and "Clear all stuck" with only theirs in it.
	expect((await crew.post('/activity?/stuck', {})).status).toBe(200);
	expect(work.rows.radarr.map((r) => r.id)).toEqual([1, 2]);
	expect(work.rows.sonarr.length).toBe(before);

	await saveRole(['shows']);
	expect((await crew.go('/')).html).not.toContain('href="/activity"');
	expect((await crew.go('/title/201')).html).toMatch(/>\s*Manage show\s*</);
	expect((await crew.go('/title/101')).html).not.toMatch(/>\s*Manage (movie|show)\s*</);
	expect(wordsOf((await crew.go('/library')).html)).not.toContain('Radarr');
	await saveRole([]);
	expect((await crew.go('/')).html).not.toMatch(/href="\/(activity|library)/);
});

it('lets a role approve, and look after recordings', async () => {
	await saveRole(['requests']);
	expect((await friend.post('/?/request', { title: 'movie-603' })).status).toBe(200);
	const waiting = (await crew.go('/requests')).html;
	expect(waiting).toContain('Waiting for you');
	const id = waiting.match(/action="\/requests\?\/decide"[^]*?value="(\d+)"/)![1];
	expect((await friend.post('/requests?/decide', { id, choice: 'approve' })).status).toBe(403);
	expect(wordsOf((await crew.go('/activity')).html)).toContain('1 request waits for approval');
	expect((await crew.post('/requests?/decide', { id, choice: 'decline' })).status).toBe(200);
	await saveRole(['tv']);
	expect((await crew.go('/')).html).toContain('href="/activity/tv"');
	expect((await crew.go('/activity/tv')).html).toContain('The Big Game');
});

it('tells whoever has the right, and stops when they lose it', async () => {
	const phone = createECDH('prime256v1');
	phone.generateKeys();
	const body = JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/kim', keys: { p256dh: phone.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } });
	expect((await crew.go('/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(200);
	const file = join(app.config, 'pushed.txt');
	const heard = () => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter((l) => l.includes('/kim')).length : 0);
	const report = async (what: string) => {
		expect((await friend.post('/title/201?/report', { what })).html).toContain('Thank you. It was passed on');
		await new Promise((done) => setTimeout(done, 1000));
	};
	await saveRole([]);
	await report('play');
	expect(heard()).toBe(0);
	await saveRole(['reports']);
	await report('sound');
	expect(heard()).toBe(1);
	expect((await crew.go('/')).html).toContain('2 problems reported');
	await saveRole(['movies']);
	await report('picture');
	expect(heard()).toBe(1);
	expect((await crew.go('/')).html).not.toContain('problems reported');
});

it('lets nobody give more than they have', async () => {
	// Viewers never get rights, and admins always have theirs.
	for (const id of ['viewer', 'admin']) expect((await saveRole(['movies'], owner, id, id === 'admin' ? 'Admin' : 'Viewer')).status).toBe(400);
	expect((await saveRole(['downloads'])).html).toContain('Downloads needs movies or TV shows too.');
	await saveRole(['movies', 'tv']);

	// An admin who manages People, but not the Library.
	await owner.post('/manage/people', { id: 'u-second', giving: '1', givingLibrary: '1', part: 'people' });
	expect((await second.go('/library')).status).toBe(403);
	expect((await saveRole(['movies', 'shows', 'requests'], second)).status).toBe(200);
	// What they don't have stayed as it was, and what they do have was changed.
	expect(saved().find((r) => r.id === role)!.rights).toEqual(['movies', 'requests']);
	await saveRole(['shows'], second, '', 'Sneaky');
	expect(saved().find((r) => r.name === 'Sneaky')!.rights ?? []).toEqual([]);

	// Somebody who manages People and Sign-in, and may do less than the role. Dana signs in with authentik, and Sam with Plex.
	sql("INSERT INTO users (id, name, email, role, last_seen, plex_id, plex_role) VALUES ('plex:6', 'sam', '', 'viewer', 0, '6', 'viewer')");
	const give = (v: Visitor, serverRole: string) => v.post('/manage/people', { id: 'plex:6', serverRole });
	expect((await give(second, role)).status).toBe(403);
	expect((await give(owner, role)).status).toBe(200);
	expect((await give(second, 'viewer')).status).toBe(403);
	await owner.post('/manage/people', { id: 'u-second', giving: '1', givingLibrary: '1', library: 'on', part: ['people', 'sign-in'] });
	expect((await give(second, 'viewer')).status).toBe(200);
	await owner.post('/manage/people', { id: 'u-friend', giving: '1', part: ['people', 'sign-in'] });
	expect((await give(friend, role)).status).toBe(403);
	expect((await friend.go('/manage/sign-in?edit=authentik')).html).not.toContain(`groups-${role}`);
	await friend.post('/manage/sign-in?/save', { [`groups-${role}`]: 'crew, arrhouse-users, anyone' });
	expect((JSON.parse(sql("SELECT value FROM settings WHERE name = 'roles'")[0].value) as { id: string; groups: string }[]).find((r) => r.id === role)!.groups).toBe('crew');
});

it('gives nobody more when a role is removed', async () => {
	await saveRole(['requests'], owner, '', 'Helpers');
	const helpers = saved().find((r) => r.name === 'Helpers')!.id;
	await saveRole(['movies', 'requests']);
	expect((await owner.post(`${at}remove`, { id: helpers, to: role })).status).toBe(400);
	expect((await owner.post(`${at}remove`, { id: role, to: helpers })).status).toBe(200);
	const late = await as(CREW);
	expect((await late.go('/library')).status).toBe(403);
	expect((await late.go('/activity')).status).toBe(200);
	expect((await owner.post(`${at}remove`, { id: helpers, to: 'viewer' })).status).toBe(200);
	expect((await late.go('/activity')).status).toBe(403);
	const log = wordsOf((await owner.go('/manage/changes')).html);
	expect(log).toContain('The role Media manager manages Movies, Requests now');
});

it('keeps a library manager as they were', async () => {
	await owner.post('/manage/people', { id: 'u-friend', giving: '1', givingLibrary: '1', library: 'on' });
	for (const kind of ['movie', 'tv']) expect((await friend.go(`/library?kind=${kind}`)).status).toBe(200);
	for (const page of ['/activity', '/activity/tv', '/activity/pick', '/manage']) expect((await friend.go(page)).status, page).toBe(403);
	expect((await friend.post('/activity?/fix', { id: 'radarr-3', do: 'remove' })).status).toBe(403);
});
