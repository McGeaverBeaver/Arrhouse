import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { App, Visitor } from './app.ts';
import { KEYS, PEOPLE, control, startStandIns } from './stand-ins.ts';

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let admin: Visitor;
let answer: object | null = null;
let raw = '';
const asked: { path: string; headers: IncomingHttpHeaders }[] = [];
const github = createServer((req, res) => {
	asked.push({ path: req.url!, headers: req.headers });
	if (raw) return void res.writeHead(200).end(raw);
	res.writeHead(answer ? 200 : 503).end(JSON.stringify(answer ?? {}));
});
const [major, minor, patch] = pkg.version.split('.').map(Number);
const is = (v: string, more: object = {}) => void (answer = { tag_name: v, draft: false, prerelease: false, ...more });
const NEXT = `${major}.${minor}.${patch + 1}`;
const see = async () => (await admin.go('/settings')).html;
const check = () => admin.post('/manage/version?/check', {});

beforeAll(async () => {
	services = await startStandIns();
	await new Promise<void>((done) => github.listen(0, '127.0.0.1', done));
	is(`v${NEXT}`);
	app = new App({ PLEX_TV_URL: services.tv, GITHUB_API_URL: `http://127.0.0.1:${(github.address() as AddressInfo).port}` });
	await app.start({ LOCAL_LOGIN: 'true' });
	admin = new Visitor(app.url);
	await admin.post('/auth/local', { code: app.code() });
	await admin.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-viewer': 'arrhouse-users', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-admins' });
}, 60_000);
afterAll(async () => { await app.stop(); services.close(); github.close(); });

it('finds a newer version by itself, and tells GitHub nothing', async () => {
	expect(await see()).toContain(`Version ${pkg.version}`);
	expect(await see()).toContain('Update available');
	const page = (await admin.go('/manage/version')).html;
	expect(page).toContain(`Version ${NEXT} is available`);
	expect(page).toContain(`https://github.com/McGeaverBeaver/Arrhouse/releases/tag/v${NEXT}`);
	expect(asked).toHaveLength(1);
	expect(asked[0].path).toBe('/repos/McGeaverBeaver/Arrhouse/releases/latest');
	expect(asked[0].headers['user-agent']).toBe('Arrhouse');
	expect(JSON.stringify(asked)).not.toContain(pkg.version);
});

it('compares numbers, and leaves out what isn’t for everyone', async () => {
	for (const [tag, more, shown] of [[`v${major}.${minor}.${patch + 90}`, {}, true], [`v${pkg.version}`, {}, false], [`v${major}.${minor + 10}.0`, {}, true], [`v${major}.0.0`, {}, false]] as [string, object, boolean][]) {
		is(tag, more);
		await check();
		expect([tag, (await see()).includes('Update available')]).toEqual([tag, shown]);
	}
	for (const [tag, more] of [[`v${NEXT}`, { prerelease: true }], [`v${NEXT}`, { draft: true }], [`v${NEXT}-beta`, {}], ['v9.9.9/../../evil', {}]] as [string, object][]) {
		is(tag, more);
		await check();
		expect(await see()).not.toContain('Update available');
	}
});

it('says when it last looked, with one full stop', async () => {
	is(`v${pkg.version}`);
	expect((await check()).html).toMatch(/Last checked \w{3} \d{1,2}, \d{4}, \d{1,2}:\d\d\s[AP]M\.</);
});

it('stays quiet when GitHub doesn’t answer, and keeps what it knew', async () => {
	is(`v${NEXT}`);
	await check();
	answer = null;
	expect((await check()).html).toContain('GitHub couldn’t be reached.');
	raw = 'null';
	const odd = await check();
	expect([odd.status, odd.html.includes('GitHub couldn’t be reached.')]).toEqual([502, true]);
	raw = '';
	expect(await see()).toContain('Update available');
});

it('can be turned off, and doesn’t ask then', async () => {
	await admin.post('/manage/version?/turn', {});
	expect(await see()).toContain(`Version ${pkg.version}`);
	expect(await see()).not.toContain('Update available');
	const before = asked.length;
	expect((await check()).status).toBe(400);
	await app.stop();
	await app.start({ LOCAL_LOGIN: 'true' });
	await new Promise((r) => setTimeout(r, 500));
	expect(asked).toHaveLength(before);
});

it('is only for people who manage the site', async () => {
	control.person = PEOPLE.friend;
	const dana = new Visitor(app.url);
	const { html } = await dana.go('/settings');
	expect(html).toContain('Home page');
	expect(html).not.toContain(pkg.version);
	// That one is for the public demo alone.
	expect(html).not.toContain('Show me around');
	expect((await dana.go('/manage/version')).status).toBe(403);
	expect((await dana.post('/manage/version?/turn', { on: 'on' })).status).toBe(403);
});
