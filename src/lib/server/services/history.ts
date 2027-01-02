import type { LastPlays, SessionUser, Watched, Lately } from '#lib/types.ts';
import { connection, mediaServer } from './connections.js';
import * as jellyfin from './jellyfin-history.js';
import { getItem, type Item } from './media.js';
import * as tautulli from './tautulli.js';

/**
 * What was watched: from Tautulli with Plex, and from the server itself with Jellyfin. Everyone sees which titles are
 * popular, without who or how many. What one person watched, and when, is only ever handed to pages for admins. For
 * that person themselves it decides what is suggested, and the page doesn't say why.
 */
type Someone = Pick<SessionUser, 'id' | 'email'>;
const source = () => (mediaServer() === 'jellyfin' ? jellyfin : tautulli);

export const historyReady = () => connection(mediaServer() === 'jellyfin' ? 'jellyfin' : 'tautulli') !== null;

let popular: string[] = [];
export async function refreshPopular() {
	if (!historyReady()) return void (popular = []);
	try {
		popular = await source().popular();
	} catch (error) {
		console.error('What is popular could not be updated:', error instanceof Error ? error.message : error);
	}
}

/** What more than one person here watched lately, as far as this person may see it. */
export function popularHere(sections: string[], limit: number): Item[] {
	const found: Item[] = [];
	for (const key of popular) {
		const item = getItem(key, sections);
		if (item && found.push(item) === limit) break;
	}
	return found;
}

/** What someone watched, latest first, each title once, with when. Only for choosing what to suggest to that same person. */
export const watchedBy = (user: Someone): Promise<{ key: string; title: string; at: number }[]> => source().watchedBy(user);
/** Everything someone watched to the end, by the keys of the media server: movies and whole shows, and for other shows which episodes, as "2x4". */
export interface Finished { whole: Set<string>; parts: Map<string, Set<string>> }
/** Only for choosing what to show to that same person. */
export const finishedOf = (user: Someone): Promise<Finished> => source().finishedOf(user);

// ---- For admins only.

/** What someone watched last. Null when it isn't known who they are on the server. */
export const lastWatchedBy = (user: Someone): Promise<Watched[] | null> => source().lastWatchedBy(user);
/** When a title was last watched, in words. Empty when nothing keeps track of that. */
export const lastWatched = async (item: Pick<Item, 'key' | 'type'> | undefined): Promise<string> => (item && historyReady() ? source().lastWatched(item) : '');

// ---- For whoever may see Analytics.

export const watching = (): Promise<Lately> => source().watching();
/** When each title was last watched. */
export const lastPlays = (): Promise<LastPlays> => source().lastPlays();
