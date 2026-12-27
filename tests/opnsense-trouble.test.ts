import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, startStandIns } from './stand-ins.ts';

const folder = mkdtempSync(join(tmpdir(), 'trouble-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(folder, 'k'), '-out', join(folder, 'c'), '-days', '2', '-subj', '/CN=OPNsense.internal'], { stdio: 'ignore' });
const fire = { hang: false, breaks: false, status: 200, clock: 1000, sent: 1e9 };
const server = https.createServer({ key: readFileSync(join(folder, 'k')), cert: readFileSync(join(folder, 'c')) }, (_req, res) => {
	if (fire.hang) return;
	if (fire.breaks) return void res.writeHead(200, { 'content-length': '500' }).write('{"time":', () => res.destroy());
	fire.clock += 10;
	fire.sent += 1e8;
	res.writeHead(fire.status, { 'content-type': 'application/json' }).end(JSON.stringify({ time: fire.clock, interfaces: { wan: { name: 'WAN', 'bytes transmitted': String(fire.sent) } } }));
});
let services: Awaited<ReturnType<typeof startStandIns>>;
let site: App;
let admin: Visitor;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const save = () => admin.post('/manage?/save', { id: 'opnsense', url: `https://127.0.0.1:${(server.address() as AddressInfo).port}`, key: 'k', secret: 's', speed: '1000', way: '' });

beforeAll(async () => {
	services = await startStandIns();
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	// No upload speed in Plex, so the gauge only has OPNsense. A site with Jellyfin is the same.
	control.upload = 0;
	site = await new App({ PLEX_TV_URL: services.tv }).start({ LOCAL_LOGIN: 'true' });
	admin = new Visitor(site.url);
	await admin.post('/auth/local', { code: site.code() });
	await admin.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	expect((await save()).html).toContain('Saved. Connected.');
}, 60_000);
afterAll(async () => {
	await site.stop();
	services.close();
	server.closeAllConnections();
	server.close();
	rmSync(folder, { recursive: true, force: true });
});

it('shows the gauge again once OPNsense is back', async () => {
	await admin.go('/streams/capacity');
	fire.status = 500;
	await wait(320);
	await admin.go('/streams/capacity');
	const page = (await admin.go('/activity')).html;
	expect(page).toContain('Not known right now');
	expect(page).toContain('OPNsense can’t be read. It answered with an error (500).');
	fire.status = 200;
	// Far longer than the longest wait after a failure. Pages are opened, but none has a gauge that could ask.
	await wait(3000);
	expect(JSON.parse((await admin.go('/streams')).html).capacity).toMatchObject({ left: null, live: true });
	// So the gauge is there, and asks.
	await admin.go('/streams/capacity');
	expect(JSON.parse((await admin.go('/streams')).html).capacity).toMatchObject({ left: expect.any(Number), live: true });
});

it('stays up when OPNsense takes the question and never answers', async () => {
	await save();
	fire.hang = true;
	await admin.go('/streams/capacity?now').catch(() => {});
	expect((await fetch(`${site.url}/health`).catch(() => ({ status: 'the app has stopped' }))).status, site.log.slice(-900)).toBe(200);
	expect(JSON.parse((await admin.go('/streams')).html).capacity.warn).toMatch(/Nothing answered at 127\.0\.0\.1:\d+ in time\./);
	fire.hang = false;
	fire.breaks = true;
	expect((await save()).html).toContain('Could not reach 127.0.0.1');
	expect((await fetch(`${site.url}/health`)).status).toBe(200);
}, 30_000);
