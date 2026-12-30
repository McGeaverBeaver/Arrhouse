import { forgetForYou } from '../foryou.js';
import { db, getSecret, getSetting, setSetting } from '../db.js';
import { refreshCalendar } from './calendar.js';
import { forgetServices } from './activity.js';
import { connection, mediaServer, saveConnection, SERVICES, testConnection, type MediaServer, type ServiceId } from './connections.js';
import { getJson, join, request, ServiceError } from './http.js';
import { isAtHome, lastingAddress, offered } from './look.js';
import { refreshRecordings } from './opendvr.js';
import { forgetLibrary, forgetServer, syncLibrary } from './media.js';
import { finishPin, plexHeaders, plexTv, startPin } from './plextv.js';
import { switchServer } from '../server-login.js';
import { machine } from './jellyfin.js';
import { forgetSeerr, refreshRequests } from './seerr.js';
import { refreshPopular } from './history.js';

/** What has to be read again after a connection changed. */
export function connectionChanged(id: ServiceId) {
	forgetServices();
	offered.forget();
	if (id === mediaServer()) {
		forgetServer();
		void syncLibrary();
	}
	if (id === 'seerr') {
		forgetSeerr();
		void refreshRequests();
	}
	if (id === 'tautulli' || id === 'jellyfin') void refreshPopular();
	if (id === mediaServer() || id === 'seerr' || id === 'tautulli') forgetForYou();
	if (id === 'opendvr') void refreshRecordings();
	if (id === 'sonarr' || id === 'radarr') void refreshCalendar();
}

/**
 * Makes the site about the other kind of server. What was saved for the first one stays, so going back is easy, but
 * nobody who came in with an account there is signed in anymore.
 */
export function changeServer(to: MediaServer) {
	setSetting('media_server', to === 'plex' ? '' : to);
	db.prepare("DELETE FROM sessions WHERE kind IN ('plex', 'jellyfin')").run();
	forgetLibrary();
	forgetSeerr();
	forgetForYou();
	forgetServices();
	void refreshRequests();
	void syncLibrary().then(refreshPopular);
}

/**
 * Signing in with Jellyfin holds on to the address and key it was switched on with. When the owner changes those of the
 * same server, that is their word for it, so it goes on working.
 */
export async function keepJellyfinLogin() {
	const before = getSetting('login_jellyfin').split(' ')[0];
	if (before && before === (await machine(true).catch(() => ''))) await switchServer(true);
}

// ---- The Plex servers of whoever signed in.

/** How it went, in the address after coming back from Plex. */
export const PLEX_SAYS: Record<string, string> = {
	connected: 'Plex is connected. Your library is being read now.',
	choose: '',
	cancelled: 'Plex sign-in wasn’t finished. Please try again.',
	none: 'That Plex account doesn’t own a server. Sign in with the account that does.',
	unreachable: 'Your Plex server was found, but this app can’t reach it. Enter its address and token under Plex.',
	refused: 'Your Plex server was found, but it refused the sign-in. Please try again, or enter its address and token under Plex.',
	unavailable: 'Plex isn’t answering right now. Please try again in a few minutes.'
};

export const startPlex = (back: string) => startPin(back, plexHeaders());
export const finishPlex = (id: number) => finishPin(id, plexHeaders());

interface Device { name: string; provides: string; owned: boolean; clientIdentifier: string; connections?: { protocol: string; address: string; port: number; uri: string; local: boolean; relay: boolean }[] }
export interface Server { id: string; name: string; url: string }

/** The first address where this very server answers. The token is only used once that is certain. */
async function reach(d: Device): Promise<string | null> {
	const usable = (d.connections ?? []).filter((c) => !c.relay).sort((a, b) => Number(b.local) - Number(a.local));
	const host = (c: { address: string }) => (c.address.includes(':') ? `[${c.address}]` : c.address);
	const urls = [...new Set([...usable.filter((c) => c.local).map((c) => `http://${host(c)}:${c.port}`), ...usable.map((c) => c.uri)])];
	const answers = await Promise.all(
		urls.map((url) =>
			getJson<{ MediaContainer?: { machineIdentifier?: string } }>(join(url, '/identity'), {}, 5000).then((r) => r.MediaContainer?.machineIdentifier === d.clientIdentifier, () => false)
		)
	);
	return urls.find((_, i) => answers[i]) ?? null;
}

export async function ownServers(token: string): Promise<{ found: Server[]; unreachable: string[] }> {
	const devices = await getJson<Device[]>(plexTv('/api/v2/resources', { includeHttps: '1' }), plexHeaders(token), 15_000);
	const own = devices.filter((d) => d.owned && d.provides.split(',').includes('server'));
	const all = await Promise.all(own.map(async (d) => ({ id: d.clientIdentifier, name: d.name, url: await reach(d) })));
	return { found: all.filter((s): s is Server => s.url !== null), unreachable: all.filter((s) => !s.url).map((s) => s.name) };
}

/** When someone has several servers, the choice waits here. The token never goes to the browser. */
let waiting: { user: string; token: string; servers: Server[]; until: number } | null = null;

export function offerServers(user: string, token: string, servers: Server[]) {
	waiting = { user, token, servers, until: Date.now() + 15 * 60_000 };
}
const offer = (user: string) => (waiting && waiting.user === user && waiting.until > Date.now() ? waiting : null);
export const offeredServers = (user: string) => offer(user)?.servers.map(({ id, name }) => ({ id, name })) ?? [];

export function takeServer(user: string, id: string): { server: Server; token: string } | null {
	const o = offer(user);
	const server = o?.servers.find((s) => s.id === id);
	if (!o || !server) return null;
	waiting = null;
	return { server, token: o.token };
}

export async function usePlex(server: Server, token: string) {
	const result = await testConnection('plex', server.url, token);
	if (result.ok) {
		saveConnection('plex', server.url, token);
		connectionChanged('plex');
	}
	return { ok: result.ok, message: result.ok ? `${server.name}: ${result.message}` : `${server.name} could not be connected. ${result.message}` };
}

/** Moves saved connections from a name to the address of the same app on the home network, where there is one. */
export async function useNumbers(ids: ServiceId[]): Promise<{ ok: boolean; lines: string[]; saved: ServiceId[] }> {
	const all = await Promise.all(
		ids.map(async (id) => {
			const { url, key } = connection(id)!;
			return { id, url, key, to: await lastingAddress(id, url, key) };
		})
	);
	const saved: ServiceId[] = [];
	const lines = all.map(({ id, url, key, to }) => {
		const { name } = SERVICES[id];
		if (!to) return `${name} stays at ${url}, because it didn’t answer at an IP address on your network.`;
		// Somebody may have changed it in the meantime.
		if (connection(id)?.url !== url) return `${name} was changed just now, so it was left as it is.`;
		saveConnection(id, to, key);
		connectionChanged(id);
		saved.push(id);
		return `${name} is at ${to} now.`;
	});
	return { ok: saved.length === ids.length, lines, saved };
}

// ---- Seerr already knows Sonarr and Radarr, so it can fill them in.

interface Arr { hostname: string; port: number; apiKey: string; useSsl?: boolean; baseUrl?: string; is4k?: boolean; isDefault?: boolean }

/**
 * Signs in to Seerr as the Plex account that owns the server, reads Seerr's own key, and signs out. Whatever
 * answers at the address gets the Plex token, and anything can say that it is Seerr. So only the owner may do this.
 */
async function seerrKey(url: string): Promise<string> {
	if (mediaServer() === 'jellyfin') throw new ServiceError('Enter Seerr’s API key under Seerr below and save it, then press this button again.');
	const plex = connection('plex');
	if (!plex) throw new ServiceError('Connect Plex first, or enter Seerr’s API key further down.');
	const status = await getJson<{ version?: string; commitTag?: string }>(join(url, '/api/v1/status'), {});
	if (!status.version || status.commitTag === undefined) throw new ServiceError('Something answered, but not Seerr. Check the address and port.');
	const byHand = 'Seerr did not let your Plex account in as an admin. Enter its API key under Seerr below, save it, then press this button again.';
	let cookie = '';
	try {
		const signedIn = await request(join(url, '/api/v1/auth/plex'), { 'content-type': 'application/json' }, 15_000, { method: 'POST', body: JSON.stringify({ authToken: plex.key }) });
		cookie = signedIn.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
		const { apiKey } = await getJson<{ apiKey?: string }>(join(url, '/api/v1/settings/main'), { cookie });
		if (!apiKey) throw new ServiceError(byHand);
		return apiKey;
	} catch (error) {
		throw error instanceof ServiceError && error.status ? new ServiceError(byHand) : error;
	} finally {
		if (cookie) await request(join(url, '/api/v1/auth/logout'), { cookie }, 5000, { method: 'POST' }).catch(() => {});
	}
}

export async function fillFromSeerr(url: string, owner: boolean): Promise<{ ok: boolean; lines: string[]; saved: ServiceId[] }> {
	const saved: ServiceId[] = [];
	const lines: string[] = [];
	let ok = true;
	const keep = (id: ServiceId, address: string, key: string) => {
		saveConnection(id, address, key);
		connectionChanged(id);
		saved.push(id);
	};
	const known = getSetting('url:seerr') && new URL(getSetting('url:seerr')).origin === new URL(url).origin ? getSecret('seerr') : '';
	let key = known;
	try {
		if (!key && !owner) throw new ServiceError('Enter Seerr’s API key under Seerr below and save it, then press this button again. Only the owner of this site can connect it with the Plex sign-in.');
		key ||= await seerrKey(url);
		const result = await testConnection('seerr', url, key);
		if (!result.ok) throw new ServiceError(result.message);
	} catch (error) {
		return { ok: false, saved, lines: [error instanceof ServiceError ? error.message : 'Seerr answered in a way we did not expect.'] };
	}
	keep('seerr', url, key);
	lines.push('Seerr is connected.');

	for (const id of ['sonarr', 'radarr'] as const) {
		const { name } = SERVICES[id];
		if (connection(id)) {
			lines.push(`${name} was already connected, so it was left as it is.`);
			continue;
		}
		const list = await getJson<Arr[]>(join(url, `/api/v1/settings/${id}`), { 'x-api-key': key }).catch(() => null);
		const one = list?.filter((s) => !s.is4k).sort((a, b) => Number(b.isDefault ?? 0) - Number(a.isDefault ?? 0))[0];
		if (!one?.apiKey) {
			lines.push(`Seerr has no ${name} set up. Add it below.`);
			ok = false;
			continue;
		}
		// Seerr calls its own machine localhost, and may know the others by a name that only works on its own network.
		// Its machine knows the key already. Behind a proxy it is somewhere else, and the key would leave the house.
		const its = isAtHome(url) ? [new URL(url).hostname] : [];
		const host = ['localhost', '127.0.0.1'].includes(one.hostname) ? (its[0] ?? one.hostname) : one.hostname;
		const theirs = `${one.useSsl ? 'https' : 'http'}://${host}:${one.port}${one.baseUrl ?? ''}`.replace(/\/+$/, '');
		const address = (URL.canParse(theirs) && (await lastingAddress(id, theirs, one.apiKey, its))) || theirs;
		const result = URL.canParse(address) ? await testConnection(id, address, one.apiKey) : { ok: false, message: 'Its address in Seerr is not usable.' };
		if (result.ok) keep(id, address, one.apiKey);
		else ok = false;
		lines.push(result.ok ? `${name} is connected.` : `${name} could not be reached at the address Seerr uses. ${result.message} Add it below.`);
	}
	return { ok, lines, saved };
}
