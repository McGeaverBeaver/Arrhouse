import { BlockList, isIP } from 'node:net';
import { connection } from './connections.js';
import { request } from './http.js';
import { plexHeaders, plexTv } from './plextv.js';

/**
 * Roughly where an address on the internet is. Plex answers this itself, and it already sees these
 * connections, so nobody new learns the address. The answers are only kept in memory.
 */
const HOUR = 3_600_000;
const known = new Map<string, { until: number; place: string }>();

const inside = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) inside.addSubnet(net, bits);
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10]] as const) inside.addSubnet(net, bits, 'ipv6');

const isInside = (ip: string) => inside.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');

/** Leaves out what isn't an address, and the port that some come with, as in 203.0.113.9:32400 or [2001:db8::1]:32400. */
const clean = (all: (string | undefined)[]) =>
	all.map((raw) => (raw ?? '').trim().replace(/^\[(.*)\](:\d+)?$/, '$1').replace(/^::ffff:/i, '').replace(/^([\d.]+):\d+$/, '$1')).filter((ip) => isIP(ip));

/** The first address that is on the internet, or nothing. */
export const publicAddress = (...all: (string | undefined)[]) => clean(all).find((ip) => !isInside(ip)) ?? '';
/** The first address on the local network, or nothing. The server's own address says nothing about where someone is. */
export const lanAddress = (...all: (string | undefined)[]) => clean(all).find((ip) => isInside(ip) && !/^(127\.|0\.|::1?$)/.test(ip)) ?? '';

const plain = (s: string) =>
	s.replace(/&#(x?)([\da-f]+);/gi, (_, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

async function look(ip: string, token: string): Promise<string> {
	const xml = await (await request(plexTv('/api/v2/geoip', { ip_address: ip }), { ...plexHeaders(token), accept: 'application/xml' }, 5000)).text();
	const tag = xml.match(/<location\s[^>]*>/)?.[0] ?? '';
	const value = (name: string) => plain(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '');
	return [...new Set([value('city'), value('subdivisions'), value('country')])].filter(Boolean).join(', ');
}

/** What is known so far. A new address is looked up in the background, so a slow answer never holds up the list. */
export function placeOf(ip: string): string {
	const c = connection('plex');
	const kept = known.get(ip);
	if (!c || !ip || (kept && Date.now() < kept.until)) return kept?.place ?? '';
	if (known.size > 500) known.clear();
	known.set(ip, { until: Date.now() + HOUR / 6, place: kept?.place ?? '' });
	void look(ip, c.key).then(
		(place) => known.set(ip, { until: Date.now() + 24 * HOUR, place }),
		(error) => console.error('A stream’s location could not be looked up:', error instanceof Error ? error.message : error)
	);
	return kept?.place ?? '';
}
