import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type * as Connections from '../src/lib/server/services/connections.ts';
import type * as Look from '../src/lib/server/services/look.ts';
import type * as Setup from '../src/lib/server/services/setup.ts';

/** Which address the setup takes for an app, in a made-up house: names, machines, and what answers on them. */
const names: Record<string, string> = {};
const machines: Record<string, { app: string; key?: string }> = {};
const asked: { host: string; key: string }[] = [];
let seerrSays: object[] = [];
vi.mock('node:dns/promises', () => ({
	lookup: async (host: string) => {
		if (!names[host]) throw new Error('ENOTFOUND');
		return [{ address: names[host], family: 4 }];
	}
}));
vi.mock('node:os', async (real) => ({ ...(await real<typeof import('node:os')>()), networkInterfaces: () => own }));

const net = (address: string, netmask: string) => ({ eth0: [{ family: 'IPv4', address, netmask }] });
const HOME = net('192.168.1.20', '255.255.255.0');
const DOCKER = net('172.18.0.2', '255.255.0.0');
let own = HOME;

const folder = mkdtempSync(join(tmpdir(), 'look-'));
let look: typeof Look;
let setup: typeof Setup;
let connections: typeof Connections;
beforeAll(async () => {
	process.env.CONFIG_DIR = folder;
	process.env.ORIGIN = 'http://localhost';
	vi.stubGlobal('fetch', async (input: URL, init?: RequestInit) => {
		const url = new URL(input);
		const headers = new Headers(init?.headers);
		const key = headers.get('x-api-key') ?? headers.get('x-plex-token') ?? url.searchParams.get('apikey') ?? '';
		asked.push({ host: url.host, key });
		const there = machines[`${names[url.hostname] ?? url.hostname}:${url.port}`];
		if (!there) throw new TypeError('fetch failed');
		if (key && key !== (there.key ?? there.app)) return new Response('{}', { status: 401 });
		const { app } = there;
		const path = url.pathname.replace(/^\/tv/, '');
		const said: Record<string, object | undefined> = {
			'/ping': ['Sonarr', 'Radarr'].includes(app) ? { status: 'OK' } : undefined,
			'/status': app === 'Tautulli' ? { result: 'success' } : undefined,
			'/api/v1/status': app === 'Seerr' ? { version: '3', commitTag: 'x' } : undefined,
			'/api/v1/auth/me': app === 'Seerr' ? { id: 1 } : undefined,
			'/api/v1/settings/sonarr': seerrSays,
			'/api/v1/settings/radarr': [],
			'/api/v3/system/status': { appName: app, version: '4' },
			'/library/sections': app === 'Plex' ? { MediaContainer: { Directory: [] } } : undefined
		};
		return said[path] ? Response.json(said[path]) : new Response('{}', { status: 404 });
	});
	connections = await import('../src/lib/server/services/connections.ts');
	look = await import('../src/lib/server/services/look.ts');
	setup = await import('../src/lib/server/services/setup.ts');
});
afterAll(() => {
	vi.unstubAllGlobals();
	rmSync(folder, { recursive: true, force: true });
});
beforeEach(() => {
	for (const all of [names, machines]) for (const k of Object.keys(all)) delete all[k];
	for (const id of Object.keys(connections.SERVICES) as Connections.ServiceId[]) connections.removeConnection(id);
	asked.length = 0;
	own = HOME;
	machines['192.168.1.10:32400'] = { app: 'Plex' };
	connections.saveConnection('plex', 'http://192.168.1.10:32400', 'Plex');
});
const save = (id: Connections.ServiceId, url: string, key: string) => connections.saveConnection(id, url, key);

it('knows the addresses that last from those that Docker hands out', () => {
	const at = (address: string, netmask: string) => [{ family: 'IPv4', address, netmask }] as never;
	expect(look.isLasting('192.168.1.10', at('192.168.1.20', '255.255.255.0'))).toBe(true);
	expect(look.isLasting('10.0.0.5', at('10.0.0.9', '255.0.0.0'))).toBe(true);
	expect(look.isLasting('192.168.1.10', at('172.18.0.2', '255.255.0.0'))).toBe(true);
	expect(look.isLasting('172.18.0.5', at('172.18.0.2', '255.255.0.0'))).toBe(false);
	expect(look.isLasting('172.20.0.5', at('172.20.0.2', '255.255.255.0'))).toBe(false);
	expect(look.isLasting('192.168.32.5', at('192.168.32.2', '255.255.240.0'))).toBe(false);
	expect(look.isLasting('172.16.4.5', at('192.168.1.20', '255.255.255.0'))).toBe(true);
	for (const no of ['127.0.0.1', '8.8.8.8', 'sonarr', '::1']) expect(look.isLasting(no, [])).toBe(false);
});

it('finds an app by its container name, and takes its IP address', async () => {
	names.tautulli = '192.168.1.31';
	machines['192.168.1.31:8181'] = { app: 'Tautulli' };
	expect(await look.lookAround()).toEqual({ tautulli: 'http://192.168.1.31:8181' });
});

it('takes the server’s own address before one that Docker hands out, and otherwise keeps the name', async () => {
	own = DOCKER;
	names.tautulli = '172.18.0.5';
	machines['172.18.0.5:8181'] = { app: 'Tautulli' };
	expect(await look.lookAround()).toEqual({ tautulli: 'http://tautulli:8181' });
	machines['192.168.1.10:8181'] = { app: 'Tautulli' };
	expect(await look.lookAround()).toEqual({ tautulli: 'http://192.168.1.10:8181' });
});

const fill = async (arr: object) => {
	machines['192.168.1.30:5055'] = { app: 'Seerr' };
	save('seerr', 'http://192.168.1.30:5055', 'Seerr');
	seerrSays = [{ port: 8989, apiKey: 'Sonarr', ...arr }];
	await setup.fillFromSeerr('http://192.168.1.30:5055', true);
	return connections.connection('sonarr')?.url;
};
it('takes the IP address of Sonarr when Seerr knows it by name', async () => {
	names.sonarr = '192.168.1.32';
	machines['192.168.1.32:8989'] = { app: 'Sonarr' };
	expect(await fill({ hostname: 'sonarr', baseUrl: '/tv' })).toBe('http://192.168.1.32:8989/tv');
});
it('finds Sonarr next to Seerr when only Seerr knows its name, or calls it localhost', async () => {
	machines['192.168.1.30:8989'] = { app: 'Sonarr' };
	expect(await fill({ hostname: 'sonarr' })).toBe('http://192.168.1.30:8989');
	connections.removeConnection('sonarr');
	expect(await fill({ hostname: 'localhost' })).toBe('http://192.168.1.30:8989');
});
it('keeps the name when another Sonarr, or another app, is at the IP address', async () => {
	own = DOCKER;
	names.sonarr = '172.18.0.6';
	machines['172.18.0.6:8989'] = { app: 'Sonarr' };
	machines['192.168.1.30:8989'] = { app: 'Sonarr', key: 'other' };
	expect(await fill({ hostname: 'sonarr' })).toBe('http://sonarr:8989');
	connections.removeConnection('sonarr');
	machines['192.168.1.30:8989'] = { app: 'Tautulli' };
	asked.length = 0;
	expect(await fill({ hostname: 'sonarr' })).toBe('http://sonarr:8989');
	expect(asked).not.toContainEqual({ host: '192.168.1.30:8989', key: 'Sonarr' });
});
it('never sends a key to the machine of another connection', async () => {
	own = DOCKER;
	names.sonarr = '172.18.0.6';
	machines['172.18.0.6:8989'] = { app: 'Sonarr' };
	// Whoever may change connections can put this one anywhere, and it says that it is Sonarr.
	machines['192.168.1.66:8989'] = { app: 'Sonarr' };
	save('tautulli', 'http://192.168.1.66:8989', 'x');
	save('sonarr', 'http://sonarr:8989', 'Sonarr');
	expect((await setup.useNumbers(['sonarr'])).saved).toEqual([]);
	connections.removeConnection('sonarr');
	expect(await fill({ hostname: 'sonarr' })).toBe('http://sonarr:8989');
	expect(asked.filter((a) => a.key === 'Sonarr').map((a) => a.host)).not.toContain('192.168.1.66:8989');
});
it('never sends a key out of the house when Seerr is behind a proxy', async () => {
	names['requests.example.com'] = '203.0.113.7';
	seerrSays = [{ port: 8989, apiKey: 'Sonarr', hostname: 'localhost' }, { port: 8989, apiKey: 'Sonarr', hostname: 'sonarr' }];
	machines['203.0.113.7:8989'] = { app: 'Sonarr' };
	for (const [url, port] of [['https://requests.example.com', ''], ['http://requests.example.com', ''], ['http://requests.example.com:5055', '5055'], ['https://requests.example.com:5055', '5055'], ['http://203.0.113.7:5055', '5055']]) {
		machines[`203.0.113.7:${port}`] = { app: 'Seerr' };
		save('seerr', url, 'Seerr');
		await setup.fillFromSeerr(url, true);
		expect(connections.connection('seerr')?.url).toBe(url);
		expect(connections.connection('sonarr'), url).toBeNull();
	}
	expect(asked.filter((a) => a.key === 'Sonarr' && !a.host.startsWith('localhost:'))).toEqual([]);
});
it('leaves HTTPS, public names and IP addresses as they are', async () => {
	Object.assign(names, { 'sonarr.lan': '192.168.1.32', 'sonarr.example.com': '192.168.1.32' });
	for (const port of ['', '443', '8989']) machines[`192.168.1.32:${port}`] = { app: 'Sonarr' };
	for (const url of ['https://sonarr.lan', 'http://sonarr.example.com', 'http://192.168.1.32:8989', 'http://localhost:8989', 'http://127.0.0.1:8989']) {
		expect(await look.lastingAddress('sonarr', url, 'Sonarr'), url).toBeNull();
		expect(look.goesByName(url), url).toBe(false);
	}
	expect(look.goesByName('http://sonarr:8989')).toBe(true);
});

it('moves saved connections to IP addresses, with their keys, and says which stay', async () => {
	Object.assign(names, { sonarr: '192.168.1.32', radarr: '192.168.1.33' });
	machines['192.168.1.32:8989'] = { app: 'Sonarr' };
	save('sonarr', 'http://sonarr:8989', 'Sonarr');
	save('radarr', 'http://radarr:7878', 'Radarr');
	const { ok, saved, lines } = await setup.useNumbers(['sonarr', 'radarr']);
	expect({ ok, saved }).toEqual({ ok: false, saved: ['sonarr'] });
	expect(connections.connection('sonarr')).toEqual({ url: 'http://192.168.1.32:8989', key: 'Sonarr' });
	expect(connections.connection('radarr')).toEqual({ url: 'http://radarr:7878', key: 'Radarr' });
	expect(lines.join(' ')).toContain('Radarr stays at http://radarr:7878');
});
