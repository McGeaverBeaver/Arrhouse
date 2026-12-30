import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type * as Connections from '../src/lib/server/services/connections.ts';
import type * as PlexHealth from '../src/lib/server/services/plex-health.ts';
import { App, Visitor } from './app.ts';
import { control, KEYS, startStandIns, work } from './stand-ins.ts';

const folder = mkdtempSync(join(tmpdir(), 'health-'));
const well = { ...control.account };
let services: Awaited<ReturnType<typeof startStandIns>>;
let connections: typeof Connections;
let module: typeof PlexHealth;
beforeAll(async () => {
	services = await startStandIns();
	process.env.CONFIG_DIR = folder;
	process.env.ORIGIN = 'http://localhost';
	connections = await import('../src/lib/server/services/connections.ts');
	module = await import('../src/lib/server/services/plex-health.ts');
});
afterAll(() => {
	services.close();
	rmSync(folder, { recursive: true, force: true });
});

it('says the same as the page about remote access in Plex', async () => {
	let now = 0;
	const health = () => module.plexHealth((now += 120_000));
	const when = (account: object, remoteAccess: unknown = true) => {
		control.account = { ...well, ...account };
		control.remoteAccess = remoteAccess;
		return health();
	};
	expect(await health()).toBeNull();
	connections.saveConnection('plex', services.plex, KEYS.plex);
	const fine = { healthy: true, why: '' };
	const ill = (why: string) => ({ healthy: false, why: expect.stringContaining(why) });
	expect(await when({})).toEqual(fine);
	expect(await when({ mappingState: 'waiting' })).toEqual(fine);
	expect(await when({ mappingError: 'unreachable' })).toEqual(ill('from outside'));
	expect(await when({ mappingError: 'doublenat' })).toEqual(ill('two routers'));
	expect(await when({ mappingError: 'constructor' })).toEqual(ill('a problem'));
	expect(await when({ mappingState: 'failed' })).toEqual(ill('port'));
	expect(await when({ signInState: 'invalid' })).toEqual(ill('signed in'));
	// Off on purpose.
	expect(await when({ mappingError: 'unreachable' }, false)).toEqual(fine);
	expect(await when({ mappingState: 'unknown', signInState: 'none' }, false)).toEqual(fine);
	// It doesn't say whether that was on purpose.
	expect(await when({ mappingError: 'unreachable' }, null)).toBeNull();
	expect(await when({ mappingState: 7 })).toBeNull();

	// Asked once a minute at most.
	control.account = { ...well };
	expect(await module.plexHealth(now + 59_000)).toBeNull();
	expect(await module.plexHealth(now + 60_000)).toEqual(fine);

	control.down.plex = true;
	expect(await health()).toEqual(ill('an error (500)'));
	control.down.plex = false;
	connections.saveConnection('plex', services.plex, 'somebody-else');
	expect(await health()).toBeNull();
	connections.saveConnection('plex', 'http://127.0.0.1:1', KEYS.plex);
	expect(await health()).toEqual(ill('doesn’t answer'));
});

it('counts the upload that is left the way Plex does, and never guesses', async () => {
	const { capacity, upload } = await import('../src/lib/server/services/capacity.ts');
	const { streams } = await import('../src/lib/server/services/plex-streams.ts');
	connections.saveConnection('plex', services.plex, KEYS.plex);
	const before = work.streams;
	const left = async (total: unknown, some: object[], admin = true) => {
		control.upload = total;
		work.streams = some as typeof before;
		upload.forget();
		streams.forget();
		return capacity(admin);
	};
	const on = (mbps: number, location = 'wan', state = 'playing') => ({ sessionKey: '1', type: 'movie', title: 'x', Player: { state }, Session: { bandwidth: mbps * 1000, location } });
	try {
		expect(await left(800_000, [on(12), on(54), on(5.7, 'lan')])).toEqual({ left: 92, used: 66, free: 734 });
		expect(await left('20000', [on(4.2)])).toEqual({ left: 79, used: 4.2, free: 16 });
		// What is paused sends nothing.
		expect(await left(20_000, [on(10, 'wan', 'paused')])).toEqual({ left: 100, used: 0, free: 20 });
		expect(await left(20_000, [on(30)])).toEqual({ left: 0, used: 30, free: 0 });
		// Without a location, by whether the player is at home.
		expect(await left(20_000, [{ ...on(10), Player: { state: 'playing', local: '1' }, Session: { bandwidth: 10_000 } }])).toMatchObject({ left: 100 });
		// Behind a reverse proxy everybody has an address at home. Plex still says who is away.
		expect(await left(20_000, [{ ...on(10), Player: { state: 'playing', address: '192.168.1.50' } }])).toMatchObject({ left: 50 });
		// Everyone sees the same, and it is only full or empty when it really is.
		expect(await left(800_000, [on(54)], false)).toEqual({ left: 93, used: 54, free: 746 });
		expect(await left(800_000, [on(2)], false)).toEqual({ left: 99, used: 2, free: 798 });
		expect(await left(800_000, [on(799)], false)).toEqual({ left: 1, used: 799, free: 1 });
		for (const none of [0, undefined, '', 'fast', -5]) expect(await left(none, [on(4)])).toBeNull();
		// When only its settings can't be read, the last limit still counts.
		expect(await left(800_000, [on(54)])).toMatchObject({ free: 746 });
		control.down.prefs = true;
		expect(await left(0, [on(100)])).toEqual({ left: 88, used: 100, free: 700 });
		control.down.prefs = false;
		control.down.plex = true;
		expect(await left(800_000, [])).toBeNull();
	} finally {
		Object.assign(control.down, { plex: false, prefs: false });
		work.streams = before;
		control.upload = 0;
	}
});

it('tells everyone whether Plex is healthy, and only admins why not', async () => {
	control.account = { ...well, mappingError: 'unreachable' };
	control.remoteAccess = true;
	control.upload = 20_000;
	Object.assign(work.streams[1].Player, { state: 'playing' });
	const site = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	try {
		const admin = new Visitor(site.url);
		await admin.post('/auth/local', { code: site.code() });
		await admin.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
		await admin.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
		await site.stop();
		await site.start({ LOCAL_LOGIN: 'true' });
		const local = new Visitor(site.url);
		await local.post('/auth/local', { code: site.code() });
		const friend = new Visitor(site.url);
		await friend.go('/');
		const json = async (v: Visitor, path: string, body: object = {}) => (await v.go(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).html;
		const result = async (v: Visitor) => json(v, '/test/done', { ticket: JSON.parse(await json(v, '/test/start')).ticket, outcome: { level: 3, speed: 64, slowest: 48, idle: 18, busy: 41 } });
		expect(JSON.parse(await result(friend))).toEqual({ health: { healthy: false }, capacity: { left: 79, used: 4.2, free: 16 } });
		const { capacity: theirs, list } = JSON.parse((await friend.go('/streams')).html) as { capacity: object; list: { facts: { value: string; counted?: string }[] }[] };
		expect(theirs).toEqual({ left: 79, used: 4.2, free: 16 });
		expect(list.length).toBeGreaterThan(0);
		expect(JSON.stringify(list)).not.toContain('counted');
		// Nothing else of what Plex said: no account, address or port.
		expect(JSON.parse(await result(local))).toEqual({ health: { healthy: false, why: 'Plex can’t be reached from outside your network' }, capacity: { left: 79, used: 4.2, free: 16 } });
		expect((await local.go('/activity')).html).toContain('16 Mbps available');
		// The same streams that the gauge counts are marked, and no others.
		const seen = (JSON.parse((await local.go('/streams')).html) as { list: { facts: { value: string; counted?: string }[] }[] }).list.flatMap((s) => s.facts).filter((f) => f.counted);
		expect(seen).toEqual([{ name: 'Connection', value: 'Away from home · 4.2 Mbps', counted: '4.2 Mbps' }]);
		await local.post('/manage/test?/own', {});
		expect(JSON.parse(await result(local))).toEqual({ health: null, capacity: null });
	} finally {
		control.account = { ...well };
		control.upload = 0;
		await site.stop();
	}
}, 30_000);
