import { mediaServer } from './connections.js';
import * as jellyfin from './jellyfin-streams.js';
import * as plex from './plex-streams.js';

/** Who is watching right now, on whichever server this site has. */
const source = () => (mediaServer() === 'jellyfin' ? jellyfin : plex);

export const forgetStreams = () => [plex, jellyfin].forEach((s) => s.streams.forget());
export const watching: typeof plex.watching = (user) => source().watching(user);
export const stopStream: typeof plex.stopStream = (id, message) => source().stopStream(id, message);
