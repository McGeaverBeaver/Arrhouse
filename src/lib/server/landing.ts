import { db, getSetting, setSetting } from './db.js';
import { episodesOf, libraryKnown, mediaReady, onShelf, syncLibrary, syncStatus } from './services/media.js';
import { aimOf } from './services/aims.js';
import { allRequests, isGone, isReady, titleDetails, type Request } from './services/seerr.js';

/**
 * Seerr calls a title available as soon as Radarr or Sonarr has the file. Plex or Jellyfin still has to add it, and until
 * then nobody can watch it. So a request is only ready once the title is in the library, or after a day: a title that was
 * matched wrongly there, or has no number, is never found.
 */
const PATIENCE = 24 * 3600_000;
/** How long the library is read more often for something that was just downloaded, and how often at most. */
const [FRESH, AGAIN] = [20 * 60_000, 110_000];
/** A season with fewer episodes there than it should have is taken as complete once nothing was added for this long. They are not counted alike everywhere. */
const STILL = 3600_000;

/** Those that are in the library, or were waited for long enough. */
const settled = (r: Request) => db.prepare('SELECT 1 FROM ready WHERE request_id = ?').get(r.id) !== undefined;
/** Downloaded, and not in the library yet as far as is known. */
export const isLanding = (r: Request): boolean =>
	isReady(r) && !isGone(r) && libraryKnown() && Boolean(getSetting('ready_seeded')) && !settled(r) && !(r.type === 'movie' && onShelf('movie', r.media.tmdbId).length);

/** For which reading of the library each show was already looked at. */
const looked = new Map<number, number>();
/** How many episodes of a request were there, and since when. */
const counted = new Map<number, { n: number; at: number }>();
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
	const have = (await Promise.all(keys.map((key) => episodesOf(key)))).flat();
	if (r.episodes) return r.seasons.every((s) => r.episodes!.every((n) => have.some((e) => e.season === s.seasonNumber && e.number === n)));
	const [aim, known] = [aimOf('tv', r.media), await titleDetails('tv', r.media.tmdbId).catch(() => null)];
	const seasons = r.seasons.map(({ seasonNumber: n }) => ({
		here: new Set(have.filter((e) => e.season === n).map((e) => e.number)).size,
		all: aim?.size(n) || (known?.seasons?.find((s) => s.seasonNumber === n)?.episodeCount ?? 0)
	}));
	if (seasons.some((s) => !s.here)) return false;
	if (seasons.every((s) => s.all && s.here >= s.all)) return true;
	const n = seasons.reduce((sum, s) => sum + s.here, 0);
	if (counted.get(r.id)?.n !== n) counted.set(r.id, { n, at: Date.now() });
	return Date.now() - counted.get(r.id)!.at >= STILL;
}

/** What can be watched since the last look, and what was waited for in vain. The first look only takes note, so old ones stay quiet. */
export async function newlyReady(): Promise<{ r: Request; here: boolean }[]> {
	const first = !getSetting('ready_seeded');
	const add = db.prepare('INSERT OR IGNORE INTO ready (request_id) VALUES (?)');
	const news: { r: Request; here: boolean }[] = [];
	let fresh = false;
	const waiting = new Set<number>();
	for (const r of allRequests().filter(isReady)) {
		if (settled(r)) continue;
		const here = first || isGone(r) || !mediaReady() || (await isThere(r).catch(() => false));
		if (!here) {
			db.prepare('INSERT OR IGNORE INTO landing (request_id, at) VALUES (?, ?)').run(r.id, Date.now());
			const waited = Date.now() - (db.prepare('SELECT at FROM landing WHERE request_id = ?').get(r.id) as { at: number }).at;
			fresh ||= waited < FRESH;
			if (waited < PATIENCE) {
				waiting.add(r.id);
				continue;
			}
		}
		// Written down before it is sent, so nobody hears it twice.
		if (add.run(r.id).changes && !first && !isGone(r)) news.push({ r, here });
	}
	// Also of those whose file is gone again. If it comes back, the wait starts anew. One that isn't in the list may only be missing for now, so it stays for a month.
	const known = new Set(allRequests().map((r) => r.id));
	for (const { request_id: id, at } of db.prepare('SELECT request_id, at FROM landing').all() as { request_id: number; at: number }[]) if (known.has(id) ? !waiting.has(id) : Date.now() - at > 30 * PATIENCE) db.prepare('DELETE FROM landing WHERE request_id = ?').run(id);
	for (const kept of [looked, counted]) for (const id of kept.keys()) if (!waiting.has(id)) kept.delete(id);
	if (first) setSetting('ready_seeded', '1');
	if (fresh && Date.now() - syncStatus().at > AGAIN) void syncLibrary();
	return news;
}
