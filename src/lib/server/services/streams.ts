import type { Capacity } from '#lib/types.ts';
import { mediaServer } from './connections.js';
import * as jellyfin from './jellyfin-streams.js';
import { capacity, upload } from './capacity.js';
import { forgetInternet } from './internet.js';
import * as plex from './plex-streams.js';

/** Who is watching right now, on whichever server this site has. */
const source = () => (mediaServer() === 'jellyfin' ? jellyfin : plex);

export function forgetStreams() {
	[plex.streams, jellyfin.streams, upload].forEach((s) => s.forget());
	forgetInternet();
}
type Said = Awaited<ReturnType<typeof plex.watching>> & { capacity: Capacity | null };
export const watching = async (user: Parameters<typeof plex.watching>[0]): Promise<Said> => {
	// Side by side, so a server that never answers costs its time only once.
	const [{ list, error }, left] = await Promise.all([source().watching(user), capacity(user.role === 'admin')]);
	// The server's own numbers are for stopping a stream, and could tell the same device again another day.
	return { list: user.role === 'admin' ? list : list.map((w, i) => ({ ...w, id: String(i) })), error, capacity: left };
};
export const stopStream: typeof plex.stopStream = (id, message) => source().stopStream(id, message);
