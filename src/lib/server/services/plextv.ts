import { randomUUID } from 'node:crypto';
import { getSetting, setSetting } from '../db.js';
import { nameForApps } from '../settings.js';
import { getJson, join, request } from './http.js';

export const plexTv = (path: string, query: Record<string, string> = {}) => join(process.env.PLEX_TV_URL || 'https://plex.tv', path, query);

function headersFor(setting: string, token: string): Record<string, string> {
	let id = getSetting(setting);
	if (!id) setSetting(setting, (id = randomUUID()));
	return { accept: 'application/json', 'x-plex-product': nameForApps(), 'x-plex-client-identifier': id, ...(token ? { 'x-plex-token': token } : {}) };
}
export const plexHeaders = (token = '') => headersFor('plex_client', token);
/** People who sign in count as another device, so nothing they do on Plex's side touches the server's own connection. */
export const loginHeaders = (token = '') => headersFor('plex_login_client', token);

// ---- Signing in on Plex's own page, the same way a TV app does.

export async function startPin(back: string, headers: Record<string, string>): Promise<{ id: number; url: string }> {
	const pin = (await (await request(plexTv('/api/v2/pins', { strong: 'true' }), headers, 10_000, { method: 'POST' })).json()) as { id: number; code: string };
	const params = new URLSearchParams({
		clientID: headers['x-plex-client-identifier'], code: pin.code, forwardUrl: back, 'context[device][product]': headers['x-plex-product']
	});
	return { id: pin.id, url: `${process.env.PLEX_APP_URL || 'https://app.plex.tv'}/auth#?${params}` };
}

/** The token, or null when the person came back without agreeing. */
export async function finishPin(id: number, headers: Record<string, string>): Promise<string | null> {
	for (let i = 0; i < 4; i++) {
		if (i) await new Promise((r) => setTimeout(r, 1000));
		const pin = await getJson<{ authToken?: string | null }>(plexTv(`/api/v2/pins/${id}`), headers);
		if (pin.authToken) return pin.authToken;
	}
	return null;
}
