import type { SessionUser, Watched } from '#lib/types.ts';
import { ago, plural } from '../text.js';
import { ServiceError } from './http.js';
import { api, everyone, numbersOf, type List, type Meta, type Person } from './jellyfin.js';
import { accountNumber, type Item } from './media.js';
import { DAYS, FEWEST } from './tautulli.js';

/**
 * What was watched, as Jellyfin keeps it: for each person and title only the last time, how often, and how far they
 * got. history.ts says who gets to see what of it.
 */
type Someone = Pick<SessionUser, 'id' | 'email'>;

const at = (m: Meta) => Date.parse(m.UserData?.LastPlayedDate ?? '') || 0;
/** Whether it was watched, and not turned off soon. */
const counts = (m: Meta) => m.UserData?.Played === true || Number(m.UserData?.PlayedPercentage ?? 0) >= 40;
const cut = (id: string) => encodeURIComponent(id);

/** The last things somebody watched, latest first. */
const lastOf = async (userId: string, limit: number, query: Record<string, string> = {}): Promise<Meta[]> =>
	((await api<List>('/Items', { userId, recursive: 'true', includeItemTypes: 'Movie,Episode', sortBy: 'DatePlayed', sortOrder: 'Descending', isMissing: 'false', enableImages: 'false', limit: String(limit), ...query }, 20_000)).Items ?? []).filter((m) => at(m) > 0);

/** What isn't there, or isn't there anymore, counts as nothing. */
const orNone = <T>(none: T) => (error: unknown): T => {
	if (error instanceof ServiceError && error.status === 404) return none;
	throw error;
};

/** Asks the same about everyone, a few at a time, so a small server isn't flooded. */
async function forEveryone<T>(ask: (p: Person) => Promise<T>): Promise<(T | null)[]> {
	const [waiting, answers] = [[...(await everyone())].filter((p) => !p.Policy?.IsDisabled), [] as (T | null)[]];
	await Promise.all(Array.from({ length: 4 }, async () => {
		for (let p = waiting.pop(); p; p = waiting.pop()) answers.push(await ask(p).catch(orNone(null)));
	}));
	return answers;
}

export async function popular(): Promise<string[]> {
	const since = Date.now() - DAYS * 86_400_000;
	const seen = await forEveryone(async (p) => (await lastOf(p.Id, 200)).filter((m) => at(m) >= since && counts(m)));
	const titles = new Map<string, { people: number; plays: number }>();
	for (const list of seen) {
		if (!list) continue;
		const theirs = new Map<string, number>();
		for (const m of list) theirs.set(m.SeriesId ?? m.Id, (theirs.get(m.SeriesId ?? m.Id) ?? 0) + 1);
		for (const [key, plays] of theirs) {
			const t = titles.get(key) ?? { people: 0, plays: 0 };
			titles.set(key, { people: t.people + 1, plays: t.plays + plays });
		}
	}
	return [...titles].filter(([, t]) => t.people >= FEWEST).sort(([, a], [, b]) => b.people - a.people || b.plays - a.plays).map(([key]) => key).slice(0, 80);
}

export async function watchedBy(user: Someone): Promise<{ key: string; title: string; at: number }[]> {
	const id = await accountNumber(user);
	const list = id ? (await lastOf(id, 300)).filter((m) => m.SeriesId || counts(m)) : [];
	return [...new Map(list.toReversed().map((m) => [m.SeriesId ?? m.Id, { key: m.SeriesId ?? m.Id, title: (m.SeriesId ? m.SeriesName : m.Name) ?? '', at: at(m) }])).values()].toReversed();
}

export async function finishedBy(user: Someone, kind: 'movie' | 'tv', keys: string[], since: number): Promise<Set<string>> {
	const userId = await accountNumber(user);
	if (!userId) return new Set();
	const lists = await Promise.all(
		(kind === 'movie' ? [api<List>('/Items', { userId, ids: keys.join(','), enableImages: 'false' })] : keys.map((key) => api<List>(`/Shows/${cut(key)}/Episodes`, { userId, isMissing: 'false', enableImages: 'false' }, 15_000))).map((asked) =>
			// Something they may not see anymore isn't there for them.
			asked.catch(orNone<List>({}))
		)
	);
	const done = lists.flatMap((l) => l.Items ?? []).filter((m) => m.UserData?.Played && at(m) >= since);
	return new Set(kind === 'movie' ? done.map(() => 'movie') : done.flatMap((m) => numbersOf(m).map((n) => `${m.ParentIndexNumber}x${n}`)));
}

export async function lastWatchedBy(user: Someone): Promise<Watched[] | null> {
	const id = await accountNumber(user);
	if (!id) return null;
	return (await lastOf(id, 6)).map((m) => {
		const far = Math.round(Number(m.UserData?.PlayedPercentage ?? 0));
		return {
			title: m.SeriesName ?? m.Name,
			note: [m.SeriesId && m.ParentIndexNumber != null && m.IndexNumber != null && `S${m.ParentIndexNumber} E${m.IndexNumber}`, ago(at(m)), !m.UserData?.Played && far < 85 && `stopped at ${far}%`].filter(Boolean).join(' · ')
		};
	});
}

export async function lastWatched(item: Pick<Item, 'key' | 'type'>): Promise<string> {
	const all = await forEveryone(async (p) =>
		item.type === 'show' ? (await lastOf(p.Id, 1, { parentId: item.key, includeItemTypes: 'Episode' }))[0] : ((await api<List>('/Items', { userId: p.Id, ids: item.key, enableImages: 'false' })).Items ?? []).find((m) => at(m) > 0)
	);
	const times = all.flatMap((m) => (m ? [at(m)] : []));
	return times.length ? `Last watched ${ago(Math.max(...times))} · by ${plural(times.length, 'person', 'people')} in all` : 'Nobody has watched this yet, as far as Jellyfin knows.';
}
