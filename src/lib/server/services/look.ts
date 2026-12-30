import type { Around } from '#lib/types.ts';
import { lookup } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { connection, testConnection, type ServiceId } from './connections.js';
import { getJson, isPublicHost, join } from './http.js';
import { isNzbget } from './nzbget.js';
import { recent } from './recent.js';

/**
 * Looks for the other apps, so a new admin doesn't have to type addresses. It only asks the machines that are
 * already known, on each app's usual port, for what the app tells anyone. No key is sent.
 */

export const FINDABLE = ['seerr', 'sonarr', 'radarr', 'tautulli', 'sabnzbd', 'nzbget'] as const;
export type Findable = (typeof FINDABLE)[number];

type Says = { version?: string; commitTag?: string; status?: string; result?: string };
const APPS: Record<Findable, { port: number; /** Names a container often has on a shared Docker network. */ names: string[]; path?: string; query?: Record<string, string>; is?: (r: Says) => boolean }> = {
	seerr: { port: 5055, names: ['seerr', 'jellyseerr', 'overseerr'], path: '/api/v1/status', is: (r) => Boolean(r.version) && r.commitTag !== undefined },
	sonarr: { port: 8989, names: ['sonarr'], path: '/ping', is: (r) => r.status === 'OK' },
	radarr: { port: 7878, names: ['radarr'], path: '/ping', is: (r) => r.status === 'OK' },
	tautulli: { port: 8181, names: ['tautulli'], path: '/status', is: (r) => r.result === 'success' },
	sabnzbd: { port: 8080, names: ['sabnzbd'], path: '/api', query: { mode: 'version', output: 'json' }, is: (r) => Boolean(r.version) },
	nzbget: { port: 6789, names: ['nzbget'] }
};

const usualPort = (id: Findable) => process.env[`LOOK_${id.toUpperCase()}`] || String(APPS[id].port);

async function answers(id: Findable, url: string): Promise<boolean> {
	const { path, query, is } = APPS[id];
	if (!path || !is) return isNzbget(url, 2500);
	return getJson<Says | null>(join(url, path, query), {}, 2500).then((r) => r !== null && typeof r === 'object' && is(r), () => false);
}

/** Plex can go by a long name on plex.direct that has the address in it. */
const hostOf = (url: string) => new URL(url).hostname.replace(/^(\d+)-(\d+)-(\d+)-(\d+)\.[\da-f]+\.plex\.direct$/, '$1.$2.$3.$4');

const home = new BlockList();
for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) home.addSubnet(net, bits);
const range = new BlockList();
range.addSubnet('172.16.0.0', 12);

/**
 * Whether this is an address on the home network. Docker hands out others on the networks it makes itself, and a
 * container can get a new one of those each time it starts. They are known by the ranges and sizes that Docker picks.
 */
export function isLasting(host: string, own = Object.values(networkInterfaces()).flatMap((i) => i ?? [])): boolean {
	if (!isIPv4(host) || !home.check(host)) return false;
	return !own.some(({ family, address, netmask }) => {
		if (family !== 'IPv4' || !(range.check(address) || (address.startsWith('192.168.') && netmask === '255.255.240.0'))) return false;
		const docker = new BlockList();
		docker.addSubnet(address, netmask.split('.').reduce((bits, part) => bits + Number(part).toString(2).replaceAll('0', '').length, 0));
		return docker.check(host);
	});
}

/** The home network addresses that a name stands for. */
async function numbersOf(host: string): Promise<string[]> {
	if (isIPv4(host)) return isLasting(host) ? [host] : [];
	const all = await Promise.race([lookup(host, { all: true, family: 4 }).catch(() => []), new Promise<[]>((done) => setTimeout(done, 2500, []))]);
	return all.map((a) => a.address).filter((ip) => isLasting(ip));
}

/** With HTTPS, the name belongs to the certificate. Localhost only ever means this very machine. */
const isInside = (url: URL) => url.protocol === 'http:' && !isPublicHost(url) && !/^(localhost|127\..*|\[.*\])$/.test(url.hostname);
/** Whether something is in the house for certain. A name on the internet is out, also when it comes with a port. */
export function isAtHome(address: string): boolean {
	const url = new URL(address);
	url.port = '';
	return url.protocol === 'http:' && (isIPv4(url.hostname) ? home.check(url.hostname) || url.hostname.startsWith('127.') : !isPublicHost(url) && !url.hostname.startsWith('['));
}
/** Whether an address is a name that only some networks may know. */
export function goesByName(address: string): boolean {
	const url = new URL(address);
	return isInside(url) && !isIPv4(url.hostname);
}

/**
 * The same app at an address on the home network, or null. That is the container's own, or one on a machine in `also`
 * with the port that is open there. The key goes to the first one where the right kind of app answers, and any machine
 * can say it is that. So only machines that know the key already belong in `also`, never one from another connection.
 */
export async function lastingAddress(id: ServiceId, address: string, key: string, also: string[] = []): Promise<string | null> {
	const from = new URL(address);
	if (!isInside(from) || isLasting(from.hostname)) return null;
	const at = (host: string, port = from.port) => `http://${host}${port && `:${port}`}${from.pathname}`.replace(/\/+$/, '');
	const app = FINDABLE.find((f) => f === id);
	const urls = (await numbersOf(from.hostname)).map((ip) => at(ip));
	if (app) urls.push(...(await Promise.all(also.map(numbersOf))).flat().flatMap((ip) => [at(ip), at(ip, usualPort(app))]));
	for (const url of new Set(urls)) if ((!app || (await answers(app, url))) && (await testConnection(id, url, key)).ok) return url;
	return null;
}

interface DownloadClient { implementation: string; enable?: boolean; fields?: { name: string; value?: unknown }[] }

const CLIENTS = { sabnzbd: { implementation: 'Sabnzbd', port: 8080 }, nzbget: { implementation: 'Nzbget', port: 6789 } } as const;
type Client = keyof typeof CLIENTS;
const isClient = (id: string): id is Client => Object.hasOwn(CLIENTS, id);
export interface Told { id: Client; url: string; user: string }

/** Sonarr and Radarr know where the download app is, and the username. They keep its key or password to themselves. */
async function clientsFrom(id: 'sonarr' | 'radarr'): Promise<Told[]> {
	const c = connection(id);
	if (!c) return [];
	const list = await getJson<DownloadClient[]>(join(c.url, '/api/v3/downloadclient'), { 'x-api-key': c.key }, 5000).catch(() => []);
	return (Array.isArray(list) ? list : []).flatMap((d) => {
		const app = (Object.keys(CLIENTS) as Client[]).find((k) => CLIENTS[k].implementation === d.implementation);
		if (!app) return [];
		const field = (name: string) => d.fields?.find((f) => f.name === name)?.value;
		const said = String(field('host') ?? '');
		const host = ['localhost', '127.0.0.1'].includes(said) ? hostOf(c.url) : said;
		const base = String(field('urlBase') ?? '').replace(/^\/*|\/*$/g, '');
		const url = `${field('useSsl') ? 'https' : 'http'}://${host}:${Number(field('port')) || CLIENTS[app].port}${base && `/${base}`}`;
		const user = String((app === 'nzbget' && field('username')) || '').slice(0, 200);
		return host && URL.canParse(url) ? [{ id: app, url, user }] : [];
	});
}
/** A few are enough, because every one of them is asked whether it's there. */
const clients = async () => (await Promise.all([clientsFrom('sonarr'), clientsFrom('radarr')])).flatMap((list) => list.slice(0, 5));

/** The first address where the app answers. One on the home network goes before a name, which only some networks know. */
async function firstOf(id: Findable, named: string[]): Promise<string | undefined> {
	const numbered = await Promise.all(
		named.map(async (address) => {
			const url = new URL(address);
			if (url.protocol !== 'http:') return [];
			return (await numbersOf(url.hostname)).map((ip) => address.replace(`//${url.hostname}`, `//${ip}`));
		})
	);
	const urls = [...new Set([...numbered.flat(), ...named])];
	const good = await Promise.all(urls.map((url) => answers(id, url)));
	return urls.find((_, i) => good[i]);
}

/** The address of each app that answered, and the username that Sonarr or Radarr uses for NZBGet. */
export async function lookAround(): Promise<Around> {
	const hosts = [...new Set((['plex', 'jellyfin', ...FINDABLE] as const).flatMap((id) => connection(id)?.url ?? []).map(hostOf))];
	const wanted = FINDABLE.filter((id) => !connection(id));
	const told = wanted.some(isClient) ? await clients() : [];
	const found = await Promise.all(wanted.map(async (id) => [id, await firstOf(id, [...told.filter((t) => t.id === id).map((t) => t.url), ...[...hosts, ...APPS[id].names].map((h) => `http://${h}:${usualPort(id)}`)])] as const));
	const user = told.find((t) => t.user)?.user;
	return Object.fromEntries([...found.filter(([, url]) => url), ...(user && found.some(([id, url]) => id === 'nzbget' && url) ? [['user', user]] : [])]);
}

/** What Sonarr and Radarr use for downloading, for whoever hasn't connected that here yet. */
export const offered = recent(async (): Promise<Around> => {
	const told = (await clients()).filter((t) => !connection(t.id));
	const found = await Promise.all([...new Set(told.map((t) => t.id))].map(async (id) => [id, await firstOf(id, told.filter((t) => t.id === id).map((t) => t.url))] as const));
	const user = told.find((t) => t.user)?.user;
	return Object.fromEntries([...found.filter(([, url]) => url), ...(user ? [['user', user]] : [])]);
}, () => 600);
