import { mediaServer } from './connections.js';
import * as jellyfin from './jellyfin-streams.js';
import * as plex from './plex-streams.js';

/** Who is watching right now, on whichever server this site has. */
const source = () => (mediaServer() === 'jellyfin' ? jellyfin : plex);

export const forgetStreams = () => [plex, jellyfin].forEach((s) => s.streams.forget());
export const watching: typeof plex.watching = async (user) => {
	const { list, error } = await source().watching(user);
	// The server's own numbers are for stopping a stream, and could tell the same device again another day.
	return { list: user.role === 'admin' ? list : list.map((w, i) => ({ ...w, id: String(i) })), error };
};
export const stopStream: typeof plex.stopStream = (id, message) => source().stopStream(id, message);
