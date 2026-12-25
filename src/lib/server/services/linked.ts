import { db } from '../db.js';
import { mediaServer } from './connections.js';

/** A Jellyfin account has 32 letters and digits, and a Plex account is a number. So one can't be taken for the other. */
export const isJellyfinId = (id: string) => /^[\da-f]{32}$/.test(id);
const isOurs = (id: string) => id !== '' && isJellyfinId(id) === (mediaServer() === 'jellyfin');

/**
 * The accounts of one person on the media server: the one they sign in with, and the one an admin picked for them.
 * What was linked on the other kind of server stays saved, but means nothing here.
 */
export function linkedTo(userId: string): { own: string; picked: string } {
	const row = db.prepare('SELECT plex_id, plex_account FROM users WHERE id = ?').get(userId) as { plex_id: string; plex_account: string } | undefined;
	return { own: row && isOurs(row.plex_id) ? row.plex_id : '', picked: row && isOurs(row.plex_account) ? row.plex_account : '' };
}
