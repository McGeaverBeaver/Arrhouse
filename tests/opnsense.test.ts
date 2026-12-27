import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, startStandIns, work } from './stand-ins.ts';

const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const folder = mkdtempSync(join(tmpdir(), 'opnsense-'));
/** The way OPNsense makes one for itself: nobody vouches for it, and it's for another name. */
const certificate = (name: string) => {
	const at = join(folder, name);
	execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${at}.key`, '-out', `${at}.crt`, '-days', '2', '-subj', '/CN=OPNsense.internal'], { stdio: 'ignore' });
	return { key: readFileSync(`${at}.key`), cert: readFileSync(`${at}.crt`) };
};
const first = certificate('first');
const KEY = 'opn+key/1=';
const SECRET = 'opn+secret/2=';
/** `out` is what leaves on the way to the internet, in kilobits per second. The clock is the firewall's own. */
const fire = { asked: 0, out: 0, status: 200, sent: 1e9, clock: 1000, keys: [] as string[], other: [] as string[], names: { lan: 'LAN', wan: 'OUTSIDE' } as Record<string, string> };
const server = https.createServer(first, (req, res) => {
	fire.keys.push(Buffer.from(String(req.headers.authorization).replace('Basic ', ''), 'base64').toString());
	if (req.method !== 'GET' || req.url !== '/api/diagnostics/traffic/interface') fire.other.push(`${req.method} ${req.url}`);
	fire.asked++;
	fire.clock += 10;
	fire.sent += (fire.out * 1000 * 10) / 8;
	const right = fire.keys.at(-1) === `${KEY}:${SECRET}`;
	res.writeHead(right ? fire.status : 401, { 'content-type': 'application/json' });
	// Numbers come as text.
	res.end(JSON.stringify({ time: fire.clock, interfaces: Object.fromEntries(Object.entries(fire.names).map(([id, name]) => [id, { name, 'bytes transmitted': String(id === 'wan' ? fire.sent : 5) }])) }));
});

let site: App;
let services: Awaited<ReturnType<typeof startStandIns>>;
let admin: Visitor;
let friend: Visitor;
let url = '';
type Answer = { left: number | null; live?: true; used?: number; total?: number; home?: object; warn?: string } | null;
const gauge = async (v: Visitor, now = false) => JSON.parse((await v.go(`/streams/capacity${now ? '?now' : ''}`)).html) as Answer;
const save = (more: object = {}, action = 'save') => admin.post(`/manage?/${action}`, Object.fromEntries(Object.entries({ id: 'opnsense', url, key: KEY, secret: SECRET, speed: '1000', way: '', ...more }).filter(([, v]) => v !== undefined)));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
	services = await startStandIns();
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	url = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
	control.upload = 800_000;
	const stream = (id: string, mbps: number, location: string) => ({ ...work.streams[0], sessionKey: id, Player: { ...work.streams[0].Player, state: 'playing', remotePublicAddress: '203.0.113.9' }, Session: { ...work.streams[0].Session, id, bandwidth: mbps * 1000, location } });
	work.streams = [stream('1', 12, 'wan'), stream('2', 54, 'wan'), stream('3', 6, 'lan')] as typeof work.streams;
	site = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	const owner = new Visitor(site.url);
	await owner.post('/auth/local', { code: site.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, viewerGroups: 'arrhouse-users', familyGroups: 'arrhouse-family', adminGroups: 'arrhouse-admins' });
	await owner.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	admin = owner;
	friend = new Visitor(site.url);
	await friend.go('/');
}, 60_000);
afterAll(async () => {
	await site.stop();
	services.close();
	server.closeAllConnections();
	server.close();
	rmSync(folder, { recursive: true, force: true });
});
beforeEach(() => void Object.assign(fire, { status: 200, out: 80_000 }));


it('shows what is left from Plex alone until OPNsense is connected, and asks it nothing', async () => {
	expect(await gauge(admin, true)).toEqual({ left: 92, used: 66, total: 800 });
	expect(await gauge(friend)).toEqual({ left: 90 });
	expect(fire.asked).toBe(0);
});

it('remembers its certificate and picks the way out, whatever that is called', async () => {
	expect((await save({ speed: '0' })).html).toContain('Enter the upload speed of your internet in Mbps');
	control.upload = 0;
	expect((await save({ speed: '' })).html).toContain('Enter the upload speed of your internet in Mbps');
	control.upload = 800_000;
	expect((await save({ secret: '' })).html).toContain('Enter both the key and the secret.');
	expect((await save({ secret: 'wrong' }, 'test')).html).toContain('did not accept the key and secret');
	fire.status = 403;
	expect((await save({}, 'test')).html).toContain('missing the privilege “Reporting: Traffic”');
	fire.status = 200;
	const { html } = await save();
	expect(html).toContain('Saved. Connected. It counts what goes out on OUTSIDE.');
	expect(html).toMatch(/<option value="wan" selected[^>]*>OUTSIDE/);
	expect(html).not.toContain(SECRET);
	expect(html).not.toContain(KEY);
	expect(fire.other).toEqual([]);
});

it('counts the whole home, and never Plex twice', async () => {
	// 734 of Plex's 800 are free, and 920 of the line.
	expect(await gauge(admin)).toEqual({ left: 92, live: true, used: 66, total: 800 });
	// Something else at home sends a lot, so the line has the least left.
	fire.out = 700_000;
	await wait(320);
	expect(await gauge(admin)).toEqual({ left: 30, live: true, used: 700, total: 1000 });
	expect(await gauge(friend)).toEqual({ left: 30, live: true });
	expect(JSON.parse((await friend.go('/streams')).html).capacity).toEqual({ left: 30, live: true });
	expect((await admin.go('/activity')).html).toContain('700 of 1000 Mbps');
	// A short pause isn't room for a movie. Two in a row are.
	fire.out = 0;
	await wait(320);
	expect(await gauge(admin)).toMatchObject({ used: 700 });
	await wait(320);
	expect(await gauge(admin)).toMatchObject({ left: 92, used: 66, total: 800 });
	fire.out = 5_000_000;
	await wait(320);
	expect(await gauge(admin)).toMatchObject({ left: 0 });
});

it('asks once for everybody, at its own pace, and only for an open gauge', async () => {
	await wait(320);
	fire.asked = 0;
	await Promise.all([gauge(admin), gauge(friend), gauge(admin, true), gauge(friend, true)]);
	expect(fire.asked).toBe(1);
	await Promise.all([admin.go('/streams'), friend.go('/streams'), admin.go('/activity'), gauge(friend, true), gauge(friend)]);
	expect(fire.asked).toBe(1);
	// A press goes first, but not over and over.
	await wait(130);
	await gauge(friend);
	expect(fire.asked).toBe(1);
	for (let i = 0; i < 4; i++) await gauge(friend, true);
	expect(fire.asked).toBe(2);
	await wait(1000);
	await admin.go('/streams');
	expect(fire.asked).toBe(2);
	// After a while without anybody it starts over, with two looks.
	await gauge(friend);
	expect(fire.asked).toBe(4);
});

it('goes by Plex alone when OPNsense doesn’t answer, and tells admins', async () => {
	fire.status = 500;
	await wait(320);
	expect(await gauge(admin)).toEqual({ left: 92, live: true, used: 66, total: 800, warn: 'OPNsense can’t be read. It answered with an error (500).' });
	expect(await gauge(friend)).toEqual({ left: 90, live: true });
	// It isn't asked again and again.
	fire.asked = 0;
	await wait(320);
	await gauge(admin);
	expect(fire.asked).toBe(0);
});

it('sends the key to nobody else', async () => {
	await save();
	fire.keys = [];
	server.setSecureContext(certificate('second'));
	server.closeAllConnections();
	expect(await gauge(admin)).toMatchObject({ warn: expect.stringContaining('Its certificate has changed') });
	expect((await admin.go('/manage')).html).toContain('Its certificate has changed');
	expect((await save({}, 'test')).html).toContain('Its certificate has changed');
	expect(fire.keys).toEqual([]);
	// Neither does saving something else accept it.
	expect((await save({ key: '', secret: '', speed: '900' })).html).toContain('Its certificate has changed');
	expect(fire.keys).toEqual([]);
	// Typing the key again is how an admin says that it's fine.
	expect((await save()).html).toContain('Saved. Connected.');
	expect(await gauge(admin)).toEqual({ left: 92, live: true, used: 66, total: 800 });
	// A saved key never goes to another address.
	expect((await save({ key: '', secret: '', url: url.replace('127.0.0.1', 'localhost') })).html).toContain('enter the key again');
});

it('holds on to the certificate when the rest of saving fails', async () => {
	await admin.post('/manage?/remove', { id: 'opnsense' });
	fire.status = 403;
	expect((await save()).html).toContain('missing the privilege');
	// Fixed in OPNsense, but no interface was chosen yet.
	fire.status = 200;
	expect((await admin.go('/manage')).html).toContain('No interface is chosen yet. Save it again.');
	fire.keys = [];
	server.setSecureContext(certificate('third'));
	server.closeAllConnections();
	expect((await admin.go('/manage')).html).toContain('Its certificate has changed');
	expect((await save({ key: '', secret: '' })).html).toContain('Its certificate has changed');
	for (const at of [url, `${url}/ui`, `${url}/`]) for (const action of ['test', 'save']) expect((await save({ key: '', secret: '', url: at }, action)).html, `${action} ${at}`).toContain('Its certificate has changed');
	expect(fire.keys).toEqual([]);

	// Saved while it was off, so there is no certificate to hold on to. The key waits.
	const elsewhere = { url: 'https://127.0.0.1:9' };
	expect((await save(elsewhere)).html).toContain('Nothing is listening');
	expect((await admin.go('/manage')).html).toContain('Enter the key and secret again, and save.');
	expect((await save({ ...elsewhere, key: '', secret: '' })).html).toContain('Enter the key and secret again, and save.');
	expect((await save()).html).toContain('Saved. Connected.');
	expect((await save({ key: '', secret: '' })).html).toContain('Saved. Connected.');
});

it('goes by the limit in Plex when no other speed is given', async () => {
	expect((await save({ speed: '' })).html).toContain('Saved. Connected.');
	fire.out = 200_000;
	await gauge(admin, true);
	await wait(320);
	expect(await gauge(admin)).toEqual({ left: 75, live: true, used: 200, total: 800 });
	expect((await save()).html).toContain('Saved. Connected.');
	// The box comes after the rest of the form. Sent without it, the saved speed stays.
	expect((await save({ speed: undefined })).html).toContain('Saved. Connected.');
	fire.out = 700_000;
	await wait(320);
	expect(await gauge(admin)).toMatchObject({ total: 1000 });
});

it.skipIf(!CHROME)('says where the limit comes from, and asks for the speed only when Plex has none', async () => {
	const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--no-proxy-server'] });
	const context = await browser.newContext();
	await context.addCookies([...admin.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: site.url })));
	const page = await context.newPage();
	const box = page.getByLabel('Upload speed of your internet, in Mbps');
	const needed = async () => {
		await page.goto(`${site.url}/manage?app=opnsense`);
		await box.waitFor({ timeout: 8000 });
		return box.evaluate((i: HTMLInputElement) => i.required);
	};
	expect(await needed()).toBe(false);
	expect(await page.locator('.limit').innerText()).toMatch(/800 Mbps\s+From Plex’s settings/);
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/set.png` });
	expect(await box.inputValue()).toBe('1000');
	control.upload = 0;
	expect(await needed()).toBe(true);
	expect(await page.locator('.limit').count()).toBe(0);
	await page.getByText('Plex has no upload limit set.').waitFor();
	if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/none.png` });
	control.upload = 800_000;
	await browser.close();
}, 40_000);

it('works without an upload speed in Plex, and asks which way out when there is no usual one', async () => {
	control.upload = 0;
	fire.names = { lan: 'LAN', opt1: 'Fibre', wan: 'OUTSIDE' };
	await save();
	expect(JSON.parse((await admin.go('/streams')).html).capacity).toEqual({ left: null, live: true });
	expect(await gauge(admin)).toMatchObject({ left: 92, total: 1000 });
	delete fire.names.wan;
	const { html } = await save();
	expect(html).toContain('Choose the interface that goes to the internet');
	expect(await gauge(admin)).toBeNull();
	expect((await save({ way: 'opt1' })).html).toContain('It counts what goes out on Fibre.');
	await admin.post('/manage?/remove', { id: 'opnsense' });
	fire.asked = 0;
	expect(await gauge(admin, true)).toBeNull();
	expect(fire.asked).toBe(0);
	expect(fire.other).toEqual([]);
});

it('goes along in a backup', async () => {
	Object.assign(process.env, { CONFIG_DIR: join(folder, 'config'), ORIGIN: 'http://localhost' });
	const { settle } = await import('../src/lib/server/services/internet.ts');
	const { saveConnection } = await import('../src/lib/server/services/connections.ts');
	const { setSetting } = await import('../src/lib/server/db.ts');
	const { makeBackup, openBackup } = await import('../src/lib/server/backup.ts');
	fire.names = { opt1: 'Fibre “2”, naïve', wan: 'OUTSIDE' };
	saveConnection('opnsense', url, `${KEY}:${SECRET}`);
	setSetting('opnsense_speed', '1000');
	expect((await settle(url, `${KEY}:${SECRET}`, true)).ok).toBe(true);
	const { settings, secrets } = await openBackup(await makeBackup('correct horse battery'), 'correct horse battery');
	expect(secrets.opnsense).toBe(`${KEY}:${SECRET}`);
	expect(settings).toMatchObject({ 'url:opnsense': url, opnsense_interface: 'wan', opnsense_speed: '1000', opnsense_cert: expect.stringMatching(/^[\dA-F:]{95}$/) });
});
