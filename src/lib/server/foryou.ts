import type { SessionUser } from '#lib/types.ts';
import { db } from './db.js';
import { askerFor, own, type Asker } from './requests.js';
import { getItem, mediaReady, newest, sectionsFor, type Item } from './services/media.js';
import { isHere, isUnclaimed, seerrReady, titlesLike, tmdbId, type Kind, type Title } from './services/seerr.js';
import { watchedBy } from './services/history.js';
import { normalise } from './text.js';

/**
 * "For you": titles like the ones somebody watched, which the server doesn't have. It is worked out
 * in the background and kept in memory only, for each person apart. Nothing on the page says why a
 * title is there.
 */

const SEEDS = 14;
/** With fewer of their own, the newest of the library fills in. */
const ENOUGH = 4;
const KEEP = 80;
/** Out of this many good matches come the ones to show, so newest first doesn't mean anything goes. */
const BEST = 24;
const HOUR = 3_600_000;
const kept = new Map<string, { until: number; value: Promise<Title[]>; ready: Title[] | null }>();

interface Seed { kind: Kind; id: number }
const seedOf = (item: Item | undefined): Seed[] => {
	const id = item ? tmdbId(item.guids) : null;
	return id === null ? [] : [{ kind: item!.type === 'movie' ? 'movie' : 'tv', id }];
};

async function workOut(user: SessionUser, asker: Asker): Promise<Title[]> {
	const { sections } = await sectionsFor(user);
	const watched = await watchedBy(user).catch(() => []);
	const seeds: Seed[] = [
		...watched.flatMap((w) => seedOf(getItem(w.key, sections))),
		// What they asked for says something too, and is all there is without a history.
		...own(asker).toSorted((a, b) => b.id - a.id).map((r) => ({ kind: r.type, id: r.media.tmdbId }))
	];
	if (seeds.length < ENOUGH) seeds.push(...[...newest('movie', sections, 5), ...newest('show', sections, 5)].flatMap(seedOf));
	const chosen = [...new Map(seeds.map((s) => [`${s.kind}-${s.id}`, s])).values()].slice(0, SEEDS);
	const lists = await Promise.allSettled(chosen.map((s) => titlesLike(s.kind, s.id)));
	if (lists.length && lists.every((l) => l.status === 'rejected')) throw lists[0].reason;

	// They may have watched it before it was taken off the server.
	const seen = new Set(watched.map((w) => normalise(w.title)));
	const scores = new Map<string, { t: Title; score: number }>();
	lists.forEach((l, i) => {
		if (l.status === 'rejected') return;
		l.value.forEach((t, rank) => {
			if (t.votes < 40 || t.rating < 6 || !t.date || isHere(t) || seen.has(normalise(t.title))) return;
			const key = `${t.kind}-${t.id}`;
			const one = scores.get(key) ?? { t, score: 0 };
			one.score += (1 - i / (SEEDS * 2)) * (1 - rank / 30);
			scores.set(key, one);
		});
	});
	const now = new Date().getFullYear();
	/** Something of this year counts double against something six years old. */
	const modern = (t: Title) => 1 / (1 + Math.max(0, now - Number(t.year)) / 6);
	return [...scores.values()].sort((a, b) => b.score * modern(b.t) - a.score * modern(a.t)).slice(0, KEEP).map((s) => s.t);
}

function lookAgain(user: SessionUser, asker: Asker) {
	const old = kept.get(user.id);
	const entry = { until: Date.now() + 6 * HOUR, ready: old?.ready ?? null, value: workOut(user, asker) };
	kept.set(user.id, entry);
	entry.value.then(
		(list) => {
			entry.ready = list;
			// Early after a start there may be nothing to go by yet.
			if (!list.length) entry.until = Date.now() + HOUR / 60;
		},
		(error) => {
			entry.until = Date.now() + HOUR / 12;
			console.error('Suggestions could not be updated:', error instanceof Error ? error.message : error);
		}
	);
	return entry;
}

/** The newest of the best matches, newest first. What the server got or somebody asked for in the meantime is left out. */
export async function forYou(user: SessionUser, asker: Asker, most: number): Promise<Title[]> {
	if (!seerrReady() || !(asker.may.movie || asker.may.tv)) return [];
	let entry = kept.get(user.id);
	if (!entry || entry.until < Date.now()) entry = lookAgain(user, asker);
	const list = entry.ready ?? (await entry.value.catch(() => []));
	return list.filter((t) => asker.may[t.kind] && isUnclaimed(t)).slice(0, BEST).sort((a, b) => b.date.localeCompare(a.date)).slice(0, most);
}

/** Something changed about what there is to go by. */
export const forgetForYou = () => kept.clear();

/** Has the row ready for everyone who was here lately. */
export async function prepareForYou() {
	if (!seerrReady() || !mediaReady()) return;
	const people = db.prepare('SELECT id, name, email, role FROM users WHERE last_seen > ?').all(Date.now() - 14 * 24 * HOUR) as unknown as SessionUser[];
	for (const user of people) {
		const entry = kept.get(user.id);
		if (entry && entry.until > Date.now()) continue;
		const asker = await askerFor(user);
		if (asker.may.movie || asker.may.tv) await lookAgain(user, asker).value.catch(() => {});
	}
}
