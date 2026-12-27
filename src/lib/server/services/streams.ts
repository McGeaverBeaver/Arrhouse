import type { Capacity } from '#lib/types.ts';
import { mediaServer } from './connections.js';
import * as jellyfin from './jellyfin-streams.js';
import { capacity, upload } from './plex-capacity.js';
import * as plex from './plex-streams.js';

/** Who is watching right now, on whichever server this site has. */
const source = () => (mediaServer() === 'jellyfin' ? jellyfin : plex);

export const forgetStreams = () => [plex.streams, jellyfin.streams, upload].forEach((s) => s.forget());
type Said = Awaited<ReturnType<typeof plex.watching>> & { capacity: Capacity | null };
export const watching = async (user: Parameters<typeof plex.watching>[0]): Promise<Said> => {
	const { list, error } = await source().watching(user);
	// The server's own numbers are for stopping a stream, and could tell the same device again another day.
	return { list: user.role === 'admin' ? list : list.map((w, i) => ({ ...w, id: String(i) })), error, capacity: await free(user.role === 'admin') };
};
/** The bandwidth that is left. Jellyfin has no such number to go by. */
export const free = async (admin: boolean) => (mediaServer() === 'plex' ? capacity(admin) : null);
export const stopStream: typeof plex.stopStream = (id, message) => source().stopStream(id, message);
