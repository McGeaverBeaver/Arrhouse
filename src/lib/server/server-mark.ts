import { createHash } from 'node:crypto';
import { connection, mediaServer } from './services/connections.js';
import { join } from './services/http.js';
import { findIcon } from './icons.js';

/**
 * The icon of the connected Plex or Jellyfin, as that server itself shows it. It belongs to them, so no copy of it comes
 * with this app, and nobody's browser has to ask that server.
 */
const DAY = 86_400_000;
let kept = { from: '', at: 0, bytes: null as Buffer | null, version: '' };
let busy = false;

async function look(from: string) {
	busy = true;
	let { bytes } = await findIcon(from).catch(() => ({ bytes: null }));
	if (!bytes && from.endsWith('.ico')) ({ bytes } = await findIcon(new URL('.', from).href).catch(() => ({ bytes: null })));
	// One that is down for a moment keeps the icon it had.
	const now = bytes ?? (kept.from === from ? kept.bytes : null);
	kept = { from, at: Date.now(), bytes: now, version: now ? createHash('sha256').update(now).digest('hex').slice(0, 12) : '' };
	busy = false;
}
/** Nobody waits for it: the first page after a start goes without. */
function current() {
	const c = connection(mediaServer());
	if (!c) return null;
	// The large ones of Plex are white on grey, and look like an arrow when they are small.
	const from = join(c.url, mediaServer() === 'plex' ? '/web/favicon.ico' : '/web/').href;
	if (!busy && (kept.from !== from || Date.now() - kept.at > (kept.bytes ? 7 * DAY : DAY / 24))) void look(from);
	return kept.from === from ? kept : null;
}
export const markAddress = () => { const k = current(); return k?.version ? `/img/server?v=${k.version}` : ''; };
export const markBytes = () => current()?.bytes ?? null;
