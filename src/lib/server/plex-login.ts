import type { ServerPerson } from './server-login.js';
import { getJson } from './services/http.js';
import { sharing } from './services/plex.js';
import { finishPin, loginHeaders, plexTv, startPin } from './services/plextv.js';

/**
 * Signing in with Plex. Anyone can make a Plex account, so it has to be the one that owns this site's server, or be on
 * the list of people that server is shared with. plex.tv is asked for that list.
 */

/** Which server is connected, and whose it is. Throws when Plex can't say. */
export const whose = (maxAge: number) => sharing(maxAge).then((s) => `${s.machine} ${s.owner}`);

export async function mayEnter(account: string, maxAge: number): Promise<boolean> {
	const { owner, list } = await sharing(maxAge);
	return account === owner || list.some((s) => s.id === account);
}

export const startPlexLogin = (back: string) => startPin(back, loginHeaders());

/** Who agreed on Plex's page, or null when nobody did. */
export async function finishPlexLogin(pin: number): Promise<ServerPerson | null> {
	const token = await finishPin(pin, loginHeaders());
	if (!token) return null;
	const user = await getJson<{ id?: number; username?: string; title?: string; friendlyName?: string; email?: string }>(plexTv('/api/v2/user'), loginHeaders(token));
	if (!Number.isSafeInteger(user.id) || user.id! <= 0) throw new Error('Plex did not say who signed in.');
	return { id: String(user.id), name: user.friendlyName || user.title || user.username || 'Someone', email: (user.email ?? '').toLowerCase() };
}
