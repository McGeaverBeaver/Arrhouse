import type { SessionUser } from '#lib/types.ts';
import { db } from './db.js';
import { copies, episodesOf, mediaReady, sectionsFor } from './services/media.js';
import { accountFor, allRequests, isGone, isReady, type Request } from './services/seerr.js';
import { finishedBy, historyReady } from './services/history.js';

/**
 * Which finished requests were watched by the person who asked, so they leave that person's Home. It is looked up in
 * the background, so no page waits for it, and kept in memory only, as numbers of requests.
 */

const DAY = 86_400_000;
const SHOWN = 2 * DAY;
let seen = new Set<number>();
let said = '';

/** Something finished stays on Home for two days, or until the person who asked has watched it. */
export const isCurrent = (r: Request) => (isGone(r) ? false : isReady(r) ? Date.now() - Date.parse(r.updatedAt) < SHOWN && !seen.has(r.id) : r.status !== 3);

/** A movie to its end, by the limit set in Tautulli or Jellyfin. For a show, every episode of the seasons that were asked for. */
async function finished(user: SessionUser, r: Request, sections: string[]): Promise<boolean> {
	const keys = copies(r.type === 'movie' ? 'movie' : 'show', r.media.tmdbId, sections);
	if (!keys.length) return false;
	// What they saw before they asked isn't what they asked for.
	const done = await finishedBy(user, r.type, keys, Date.parse(r.createdAt));
	if (r.type === 'movie' || !done.size) return done.size > 0;
	const asked = r.seasons?.map((s) => s.seasonNumber) ?? [];
	if (!asked.length) return false;
	const there = (await Promise.all(keys.map((key) => episodesOf(key).catch(() => [])))).flat();
	return asked.every((n) => {
		const episodes = there.filter((e) => e.season === n && (!r.episodes || r.episodes.includes(e.number)));
		return episodes.length > 0 && episodes.every((e) => done.has(`${e.season}x${e.number}`));
	});
}

export async function noticeWatched() {
	const list = allRequests();
	seen = new Set(list.filter((r) => seen.has(r.id)).map((r) => r.id));
	const open = list.filter((r) => isReady(r) && isCurrent(r));
	if (!open.length || !historyReady() || !mediaReady()) return;
	const people = db.prepare('SELECT id, name, email, role FROM users WHERE last_seen > ?').all(Date.now() - 14 * DAY) as unknown as SessionUser[];
	try {
		for (const user of people) {
			const account = await accountFor(user);
			const theirs = open.filter((r) => r.requestedBy.id === account?.id);
			if (!theirs.length) continue;
			const { sections } = await sectionsFor(user);
			for (const r of theirs) if (await finished(user, r, sections)) seen.add(r.id);
		}
		said = '';
	} catch (error) {
		// Until it works again, the two days apply. Once in the log is enough.
		const message = error instanceof Error ? error.message : String(error);
		if (message !== said) console.error('Whether requests were watched could not be checked:', message);
		said = message;
	}
}
