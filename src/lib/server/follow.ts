import type { SessionUser } from '#lib/types.ts';
import { audit, db } from './db.js';
import { connection } from './services/connections.js';
import { ServiceError } from './services/http.js';
import { addByItself, moviesThere } from './services/library.js';
import { blockedTitles, notOutYet, series, type Title } from './services/seerr.js';
import { inTurn } from './turns.js';

/**
 * Series whose new movies come by themselves. Radarr can follow a series too, but it brings back what was removed.
 * So this keeps which movies were dealt with, and each one is added once at most. What was out before somebody turned
 * it on is never added.
 */

interface Row { series: number; name: string; since: string; checked: number; problem: string }

const DAY = 86_400_000;
const today = () => new Date().toLocaleDateString('en-CA');
const rowOf = (id: number) => db.prepare('SELECT * FROM followed WHERE series = ?').get(id) as unknown as Row | undefined;
const isDealt = (movie: number) => db.prepare('SELECT 1 FROM followed_movies WHERE movie = ?').get(movie) !== undefined;
/** From now on no series brings this movie. Also for what somebody deletes, whether its series is followed or not. */
export const dealtWith = (movie: number) => void db.prepare('INSERT OR IGNORE INTO followed_movies (movie) VALUES (?)').run(movie);

export interface Follow { on: boolean; next: string; problem: string }
/** For the page of a series. Only for who manages movies. */
export function followOf(id: number, titles: Title[]): Follow | null {
	if (!connection('radarr')) return null;
	const row = rowOf(id);
	const next = titles.find((t) => notOutYet(t.date));
	return { on: row !== undefined, next: next ? `Next: ${next.title}, in ${next.date.slice(0, 4)}.` : '', problem: row?.problem ?? '' };
}

/** One series. Whatever fails leaves the movie as it was, so it is tried again the next day. */
async function look(row: Row): Promise<void> {
	const { titles } = await series(row.series);
	const [there, blocked] = await Promise.all([moviesThere(), blockedTitles()]);
	for (const t of titles) {
		if (isDealt(t.id)) continue;
		if (there.has(t.id) || (t.date && t.date.slice(0, 10) < row.since)) dealtWith(t.id);
		// Without a date nobody knows yet whether it will be made at all. What an admin blocked stays away.
		else if (t.date && !blocked.some((b) => b.kind === 'movie' && b.id === t.id) && rowOf(row.series)) {
			const profile = await addByItself(t.id);
			dealtWith(t.id);
			audit('Arrhouse', profile ? `Added ${t.title} to Radarr, in ${profile}, because ${row.name} is followed` : `${t.title} from ${row.name} was in Radarr already`);
		}
	}
}

export function follow(user: SessionUser, id: number, on: boolean): Promise<{ ok: boolean; message: string }> {
	return inTurn('follow', async () => {
		if (!connection('radarr')) return { ok: false, message: 'Radarr isn’t connected.' };
		if (!on) {
			const row = rowOf(id);
			// What was dealt with stays known, so turning it on again brings nothing back.
			db.prepare('DELETE FROM followed WHERE series = ?').run(id);
			if (row) audit(user.name, `Turned off new movies by themselves for ${row.name}`);
			return { ok: true, message: 'New movies aren’t added by themselves anymore.' };
		}
		if (rowOf(id)) return { ok: true, message: 'New movies are added by themselves.' };
		try {
			const { name } = await series(id);
			// The list is read first. Without it nobody knows what is there.
			await moviesThere();
			db.prepare("INSERT INTO followed (series, name, since, checked, problem) VALUES (?, ?, ?, 0, '')").run(id, name, today());
			audit(user.name, `Turned on new movies by themselves for ${name}`);
		} catch (error) {
			if (!(error instanceof ServiceError)) throw error;
			return { ok: false, message: 'That didn’t work, because the series can’t be looked up right now. Try again later.' };
		}
		await check(rowOf(id)!);
		return { ok: true, message: rowOf(id)?.problem ? 'It’s on, and tries again tomorrow.' : 'New movies are added by themselves.' };
	});
}

async function check(row: Row) {
	let problem = '';
	try {
		await look(row);
	} catch (error) {
		if (!(error instanceof ServiceError)) console.error(`New movies of ${row.name} could not be added:`, error instanceof Error ? error.message : error);
		problem = error instanceof ServiceError ? error.message : 'Something went wrong.';
	}
	db.prepare('UPDATE followed SET checked = ?, problem = ? WHERE series = ?').run(Date.now(), problem, row.series);
}

/** About once a day for each series, one after the other. */
export async function followSeries() {
	if (!connection('radarr') || !connection('seerr')) return;
	const due = db.prepare('SELECT * FROM followed WHERE checked < ? ORDER BY checked').all(Date.now() - DAY) as unknown as Row[];
	for (const row of due) await inTurn('follow', async () => void (rowOf(row.series) && (await check(row))));
}
