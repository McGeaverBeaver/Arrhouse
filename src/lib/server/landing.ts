import { db, getSetting, setSetting } from './db.js';
import { episodesOf, libraryKnown, mediaReady, onShelf, syncLibrary, syncStatus } from './services/media.js';
import { allRequests, isGone, isReady, titleDetails, type Request } from './services/seerr.js';

/**
 * Seerr calls a title available as soon as Radarr or Sonarr has the file. Plex or Jellyfin still has to add it, and until
 * then nobody can watch it. So a request is only ready once the title is in the library, or after a day: a title that was
 * matched wrongly there, or has no number, is never found.
 */
const PATIENCE = 24 * 3600_000;
/** How long the library is read more often for something that was just downloaded, and how often at most. */
const [FRESH, AGAIN] = [20 * 60_000, 110_000];

/** Those that are in the library, or were waited for long enough. */
const settled = (r: Request) => db.prepare('SELECT 1 FROM ready WHERE request_id = ?').get(r.id) !== undefined;
/** Downloaded, and not in the library yet as far as is known. */
export const isLanding = (r: Request): boolean =>
	isReady(r) && !isGone(r) && libraryKnown() && Boolean(getSetting('ready_seeded')) && !settled(r) && !(r.type === 'movie' && onShelf('movie', r.media.tmdbId).length);

/** For which reading of the library each show was already looked at. */
const looked = new Map<number, number>();
async function isThere(r: Request): Promise<boolean> {
	const type = r.type === 'movie' ? 'movie' : 'show';
	let keys = onShelf(type, r.media.tmdbId);
	if (!keys.length) {
		const d = await titleDetails(r.type, r.media.tmdbId).catch(() => null);
		keys = onShelf(type, r.media.tmdbId, d?.title ?? d?.name ?? '', Number((d?.releaseDate ?? d?.firstAirDate ?? '').slice(0, 4)));
	}
	if (!keys.length) return false;
	if (r.type === 'movie' || !r.seasons?.length) return true;
	const { at } = syncStatus();
	if (looked.get(r.id) === at) return false;
	looked.set(r.id, at);
	const have = (await Promise.all(keys.map(episodesOf))).flat();
	return r.seasons.every((s) => (r.episodes ? r.episodes.every((n) => have.some((e) => e.season === s.seasonNumber && e.number === n)) : have.some((e) => e.season === s.seasonNumber)));
}

/** What can be watched since the last look, and what was waited for in vain. The first look only takes note, so old ones stay quiet. */
export async function newlyReady(): Promise<{ r: Request; here: boolean }[]> {
	const first = !getSetting('ready_seeded');
	const add = db.prepare('INSERT OR IGNORE INTO ready (request_id) VALUES (?)');
	const news: { r: Request; here: boolean }[] = [];
	let fresh = false;
	for (const r of allRequests().filter(isReady)) {
		if (settled(r)) continue;
		const here = first || isGone(r) || !mediaReady() || (await isThere(r).catch(() => false));
		if (!here) {
			db.prepare('INSERT OR IGNORE INTO landing (request_id, at) VALUES (?, ?)').run(r.id, Date.now());
			const waited = Date.now() - (db.prepare('SELECT at FROM landing WHERE request_id = ?').get(r.id) as { at: number }).at;
			fresh ||= waited < FRESH;
			if (waited < PATIENCE) continue;
		}
		db.prepare('DELETE FROM landing WHERE request_id = ?').run(r.id);
		looked.delete(r.id);
		// Written down before it is sent, so nobody hears it twice.
		if (add.run(r.id).changes && !first && !isGone(r)) news.push({ r, here });
	}
	if (first) setSetting('ready_seeded', '1');
	if (fresh && Date.now() - syncStatus().at > AGAIN) void syncLibrary();
	return news;
}
