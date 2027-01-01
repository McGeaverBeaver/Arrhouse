import type { Run } from '#lib/types.ts';
import { db } from '../db.js';

/** Whether shows go on and where they are on, by TMDB. That hardly ever changes, so it is kept for days, also over a restart. */

const RUNS: Record<string, Run> = { 'Returning Series': 'running', 'In Production': 'running', Ended: 'ended', Canceled: 'cancelled', Cancelled: 'cancelled' };
const DAY = 86_400_000;
/** A show that is over seldom comes back. */
const GOOD = { running: 4 * DAY, ended: 30 * DAY, cancelled: 30 * DAY, '': 4 * DAY } satisfies Record<Run | '', number>;

/** A channel or streaming service. `logo` is empty when it has none. */
export interface Network { name: string; logo: string }
/** `networks` is a list as text, and nothing for what was looked up before they were kept. */
interface Show { run: Run | ''; at: number; networks: string | null }
const kept = new Map<number, Show>();
let read = false;
function all() {
	if (!read) for (const r of db.prepare('SELECT id, run, at, networks FROM shows').all() as unknown as (Show & { id: number })[]) kept.set(r.id, r);
	read = true;
	return kept;
}

/** Nothing for a show that hasn't begun, and when TMDB doesn't say. */
export function learnShow(id: number, { status, networks: on = [] }: { status?: string; networks?: { name: string; logoPath?: string | null }[] }) {
	const run = RUNS[status ?? ''] ?? '';
	const networks = JSON.stringify(on.map((n): Network => ({ name: n.name, logo: n.logoPath ?? '' })));
	const at = Date.now();
	const old = all().get(id);
	if (old?.run === run && old.networks === networks && at - old.at < DAY) return;
	kept.set(id, { run, at, networks });
	db.prepare('INSERT OR REPLACE INTO shows (id, run, at, networks) VALUES (?, ?, ?, ?)').run(id, run, at, networks);
	// What nobody has come across for months goes.
	if (!old) db.prepare('DELETE FROM shows WHERE at < ?').run(at - 90 * DAY);
}
/** `undefined` as long as nobody has looked. */
export const runOf = (id: number | null): Run | '' | undefined => (id ? all().get(id)?.run : undefined);
/** `undefined` as long as nobody has looked. */
export function networksOf(id: number | null): Network[] | undefined {
	const networks = id ? all().get(id)?.networks : null;
	return networks ? JSON.parse(networks) : undefined;
}
/** Not all at the same moment, so they aren't looked up in one go. */
export const isStale = (id: number) => {
	const one = all().get(id);
	return !one || Date.now() - one.at > GOOD[one.run] * (0.8 + (id % 21) / 100);
};
