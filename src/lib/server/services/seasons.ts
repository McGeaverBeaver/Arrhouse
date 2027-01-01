import type { Run } from '#lib/types.ts';
import type { Item } from './media.js';
import { read, type Work } from './arr.js';
import { connection } from './connections.js';
import { runOf } from './running.js';
import type { Details } from './seerr.js';

/** How many seasons a show has run for. The library may hold fewer. */

interface Season { seasonNumber: number; statistics?: { nextAiring?: string; previousAiring?: string; episodeFileCount?: number; totalEpisodeCount?: number } }
interface Show extends Work { seasons?: Season[]; /** "continuing", "ended", "upcoming" or "deleted". */ status?: string }

/** Up to the last season that has begun. Specials don't count, and neither does a season that is only announced. */
function count<T extends { seasonNumber: number }>(seasons: T[] | undefined, begun: (s: T) => boolean): number {
	const real = (seasons ?? []).filter((s) => s.seasonNumber > 0).sort((a, b) => a.seasonNumber - b.seasonNumber);
	return real.findLastIndex(begun) + 1;
}
const today = () => new Date().toISOString().slice(0, 10);
/** For a show that hasn't begun, what is planned. */
export const seasonsOf = (d: Details) => count(d.seasons, (s) => !!s.airDate && s.airDate <= today()) || (d.numberOfSeasons ?? 0);

const WEEK = 7 * 86_400_000;
const HOURS = 6 * 3_600_000;
/** By TMDB, from the pages people opened. */
const looked = new Map<number, { seasons: number; at: number }>();
/** By Sonarr, for all its shows. */
let listed = { at: 0, from: '', shows: new Map<string, number>(), runs: new Map<string, Run>() };

export const learnSeasons = (id: number, d: Details) => void looked.set(id, { seasons: seasonsOf(d), at: Date.now() });

/** Asks Sonarr for its list a few times a day, and sooner once it's connected or back. */
export async function refreshSeasons(): Promise<void> {
	const from = connection('sonarr')?.url ?? '';
	if (from === listed.from && Date.now() - listed.at < HOURS) return;
	if (!from) return void (listed = { at: Date.now(), from, shows: new Map(), runs: new Map() });
	const shows = new Map<string, number>();
	const runs = new Map<string, Run>();
	for (const s of await read<Show[]>('sonarr', '/series', {}, 60_000)) {
		if (!s) continue;
		const ids = [s.tvdbId && `tvdb://${s.tvdbId}`, s.tmdbId && `tmdb://${s.tmdbId}`].filter((i) => typeof i === 'string');
		if (s.status === 'continuing' || s.status === 'ended') for (const i of ids) runs.set(i, s.status === 'ended' ? 'ended' : 'running');
		const seasons = count(s.seasons, ({ statistics: n }) => !!(n?.previousAiring || n?.episodeFileCount) || !(n?.nextAiring || n?.totalEpisodeCount === 0));
		if (seasons) for (const i of ids) shows.set(i, seasons);
	}
	listed = { at: Date.now(), from, shows, runs };
}

/** Whether a show of the library goes on. Sonarr doesn't tell whether one was cancelled. */
export function runOfItem(item: Item): Run | '' {
	if (item.type !== 'show') return '';
	const ids = item.guids.split(' ');
	return runOf(Number(ids.find((g) => g.startsWith('tmdb://'))?.slice(7)) || null) || (ids.map((g) => listed.runs.get(g)).find(Boolean) ?? '');
}

/** What is in the library when nobody knows more. */
export function seasonsRun(item: Item): number {
	const ids = item.guids.split(' ');
	const seen = looked.get(Number(ids.find((g) => g.startsWith('tmdb://'))?.slice(7)));
	if (seen?.seasons && Date.now() - seen.at < WEEK) return seen.seasons;
	return ids.map((g) => listed.shows.get(g)).find(Boolean) ?? seen?.seasons ?? item.seasons ?? 0;
}
