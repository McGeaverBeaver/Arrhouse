import { getSecret, getSetting, hasSecret, setSecret, setSetting } from '../db.js';
import { tryDvr } from './opendvr.js';
import { getJson, join, ServiceError } from './http.js';
import { tryOpnsense } from './internet.js';
import { tryJellyfin } from './jellyfin.js';
import { tryNzbget } from './nzbget.js';
import { tryTautulli } from './tautulli.js';

interface Definition {
	name: string;
	use: string;
	keyLabel: string;
	/** For a service whose key comes in two parts. They're kept as one, with a colon between them. */
	secretLabel?: string;
	/** What is saved when it asks for neither part. Then the first part is a name, and nothing to hide while typing. */
	without?: string;
	/** Where to find the key, when that isn't obvious. */
	keyHelp?: string;
	example: string;
	/** For a row on Home: it follows one of the apps on the Apps page. */
	row?: string;
	test: (url: string, key: string) => Promise<string>;
}

/** NZBGet's key is "username:password". It can also be set to ask for neither, and then it is only a colon. */
export const NO_LOGIN = ':';

const version = (v: unknown) => (typeof v === 'string' && v ? `, version ${v}` : '');

async function arr(name: string, url: string, key: string) {
	const s = await getJson<{ appName?: string; version?: string }>(join(url, '/api/v3/system/status'), { 'x-api-key': key });
	if (s.appName !== name) throw new ServiceError(`This is ${s.appName ?? 'another service'}, not ${name}.`);
	return `Connected${version(s.version)}.`;
}

export const SERVICES = {
	plex: {
		name: 'Plex',
		use: 'Your library, and who’s watching',
		keyLabel: 'Plex token',
		example: 'http://192.168.1.10:32400',
		async test(url, key) {
			const r = await getJson<{ MediaContainer?: { Directory?: unknown[] } }>(join(url, '/library/sections'), { 'x-plex-token': key });
			if (!r.MediaContainer) throw new ServiceError('Something answered, but not Plex. Check the address and port.');
			const n = r.MediaContainer.Directory?.length ?? 0;
			return `Connected. Found ${n} ${n === 1 ? 'library' : 'libraries'}.`;
		}
	},
	jellyfin: {
		name: 'Jellyfin', use: 'Your library, and who’s watching', keyLabel: 'API key',
		keyHelp: 'In Jellyfin, open Dashboard > API Keys as an admin, and add one for this site.',
		example: 'http://192.168.1.10:8096', test: tryJellyfin
	},
	sonarr: {
		name: 'Sonarr', use: 'Shows: coming up, downloads and problems', keyLabel: 'API key', example: 'http://192.168.1.10:8989',
		test: (url, key) => arr('Sonarr', url, key)
	},
	radarr: {
		name: 'Radarr', use: 'Movies: coming up, downloads and problems', keyLabel: 'API key', example: 'http://192.168.1.10:7878',
		test: (url, key) => arr('Radarr', url, key)
	},
	seerr: {
		name: 'Seerr', use: 'Finding and requesting new titles', keyLabel: 'API key', example: 'http://192.168.1.10:5055',
		async test(url, key) {
			const r = await getJson<{ id?: number }>(join(url, '/api/v1/auth/me'), { 'x-api-key': key });
			if (!r.id) throw new ServiceError('Something answered, but not Seerr. Check the address and port.');
			if (mediaServer() === 'jellyfin') await sameJellyfin(url, key);
			return 'Connected.';
		}
	},
	tautulli: {
		name: 'Tautulli', use: 'What is popular here, and for admins what was watched last', keyLabel: 'API key',
		keyHelp: 'In Tautulli, open Settings > Web Interface. It is at the bottom, under API.',
		example: 'http://192.168.1.10:8181', test: tryTautulli
	},
	sabnzbd: {
		name: 'SABnzbd', use: 'Controlling downloads in Activity', keyLabel: 'API key', example: 'http://192.168.1.10:8080',
		async test(url, key) {
			const r = await getJson<{ queue?: { version?: string }; error?: string }>(join(url, '/api', { mode: 'queue', limit: '1', output: 'json', apikey: key }), {});
			if (r.error) throw new ServiceError('It answered, but it did not accept the key.');
			if (!r.queue) throw new ServiceError('Something answered, but not SABnzbd. Check the address and port.');
			return `Connected${version(r.queue.version)}.`;
		}
	},
	nzbget: {
		name: 'NZBGet', use: 'Controlling downloads in Activity', keyLabel: 'Username', secretLabel: 'Password', without: NO_LOGIN,
		keyHelp: 'In NZBGet: Settings > Security.',
		example: 'http://192.168.1.10:6789', test: tryNzbget
	},
	prunerrxt: {
		name: 'PrunerrXT', use: 'What leaves the library soon. Never deletes at once', keyLabel: 'API key', example: 'http://192.168.1.10:3000',
		async test(url, key) {
			const r = await getJson<{ success?: boolean; data?: unknown[]; summary?: object }>(join(url, '/api/queue', { limit: '1' }), { 'x-api-key': key });
			if (!r.success || !r.summary) throw new ServiceError('Something answered, but not PrunerrXT. Check the address and port.');
			return 'Connected.';
		}
	},
	opendvr: {
		name: 'OpenDVR', use: 'TV recordings, on Home and in Activity', keyLabel: 'API token',
		keyHelp: 'In OpenDVR, open Admin and create a token under API token. It starts with odvr_ and is shown only once. If that page lists allowed addresses, add the address of this app too. The older MCP token doesn’t work here.',
		example: 'http://192.168.1.10:8089', row: 'Recorded from TV',
		test: tryDvr
	},
	opnsense: {
		name: 'OPNsense', use: 'Counts all traffic at home in Capacity', keyLabel: 'Key', secretLabel: 'Secret',
		keyHelp: 'Use a separate OPNsense user with one privilege, “Reporting: Traffic”.',
		example: 'https://192.168.1.1', test: tryOpnsense
	}
} satisfies Record<string, Definition>;

export type ServiceId = keyof typeof SERVICES;
export const isService = (id: unknown): id is ServiceId => typeof id === 'string' && Object.hasOwn(SERVICES, id);

/** A site is about one media server. Everything that is only for the other one stays out of sight, and unused. */
export type MediaServer = 'plex' | 'jellyfin';
export const mediaServer = (): MediaServer => (getSetting('media_server') === 'jellyfin' ? 'jellyfin' : 'plex');
export const serverName = () => SERVICES[mediaServer()].name;
/** Tautulli only knows Plex. Jellyfin keeps what was watched itself. */
const ONLY_WITH: Partial<Record<ServiceId, MediaServer>> = { plex: 'plex', tautulli: 'plex', jellyfin: 'jellyfin' };
export const isUsed = (id: ServiceId) => (ONLY_WITH[id] ?? mediaServer()) === mediaServer();

/** Seerr knows people and titles by their numbers on one server, so it has to be the same one. */
async function sameJellyfin(url: string, key: string) {
	const theirs = await getJson<{ serverId?: string }>(join(url, '/api/v1/settings/jellyfin'), { 'x-api-key': key }).catch(() => null);
	const ours = getSetting('jellyfin_machine');
	if (!theirs?.serverId) throw new ServiceError('This Seerr isn’t set up with Jellyfin. In Seerr, Jellyfin has to be the media server.');
	if (ours && theirs.serverId.replaceAll('-', '') !== ours) throw new ServiceError('This Seerr uses another Jellyfin server than this site.');
}

export function connection(id: ServiceId): { url: string; key: string } | null {
	if (!isUsed(id)) return null;
	const url = getSetting(`url:${id}`);
	const key = getSecret(id);
	return url && key ? { url, key } : null;
}

/** What the Manage page may see. The key itself is never included. */
export const listConnections = () =>
	(Object.keys(SERVICES) as ServiceId[]).filter(isUsed).map((id) => {
		const { name, use, keyLabel, secretLabel, without, keyHelp, example, row }: Definition = SERVICES[id];
		return { id, row: row ?? '', app: Number(getSetting(`app:${id}`)), name, use, keyLabel, secretLabel: secretLabel ?? '', isLogin: without !== undefined, keyHelp: keyHelp ?? '', example, url: getSetting(`url:${id}`), hasKey: hasSecret(id) };
	});

/** Returns the tidied address, or null when it isn't a web address. */
export function cleanUrl(input: string): string | null {
	try {
		const url = new URL(input.trim());
		if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
		return (url.origin + url.pathname).replace(/\/+$/, '');
	} catch {
		return null;
	}
}

/**
 * The key from what was typed in a form, '' when nothing was, or null when only one of two parts was.
 * `saved` says whether there is one already, because then empty means that it stays.
 */
export function typedKey(id: ServiceId, key: string, secret: string, saved: boolean): string | null {
	const { secretLabel, without }: Definition = SERVICES[id];
	if (!secretLabel) return key;
	if (!key && !secret) return saved ? '' : (without ?? '');
	return key && secret ? `${key}:${secret}` : null;
}
export function bothParts(id: ServiceId): string {
	const { keyLabel, secretLabel }: Definition = SERVICES[id];
	return `Enter both the ${keyLabel.toLowerCase()} and the ${secretLabel?.toLowerCase()}.`;
}

export async function testConnection(id: ServiceId, url: string, key: string): Promise<{ ok: boolean; message: string }> {
	try {
		return { ok: true, message: await SERVICES[id].test(url, key) };
	} catch (error) {
		return { ok: false, message: error instanceof ServiceError ? error.message : 'It answered in a way we did not expect.' };
	}
}

export function saveConnection(id: ServiceId, url: string, key: string) {
	setSetting(`url:${id}`, url);
	if (key) setSecret(id, key);
}
export function removeConnection(id: ServiceId) {
	setSetting(`url:${id}`, '');
	setSetting(`app:${id}`, '');
	setSecret(id, '');
}
