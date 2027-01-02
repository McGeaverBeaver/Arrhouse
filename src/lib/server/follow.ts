import type { SessionUser } from '#lib/types.ts';
import { audit, db } from './db.js';
import { isDealt, noteThere } from './dealt.js';
import { connection } from './services/connections.js';
import { ServiceError } from './services/http.js';
import { addByItself, moviesThere } from './services/library.js';
import { blockedTitles, notOutYet, scanRadarrNow, series, type Title } from './services/seerr.js';
import { inTurn } from './turns.js';

/**
 * Series whose new movies come by themselves. Radarr can follow a series too, but it brings back what was removed.
 * So this keeps which movies were dealt with, and each one is added once at most. What was out before somebody turned
 * it on is never added.
 */

interface Row { series: number; name: string; since: string; checked: number; problem: string }

const DAY = 86_400_000;
const OLD = 365 * DAY;
const today = () => new Date().toLocaleDateString('en-CA');
const rowOf = (id: number) => db.prepare('SELECT * FROM followed WHERE series = ?').get(id) as unknown as Row | undefined;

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
	// Reading Radarr's list notes all that is there. That comes before anything else can fail.
	await moviesThere();
	const [{ titles }, blocked] = await Promise.all([series(row.series), blockedTitles()]);
	let wrong: ServiceError | null = null;
	let some = false;
	for (const t of titles) {
		// Long before it was turned on. What has a recent date can still get a later one.
		if (t.date && Date.parse(t.date) < Date.parse(row.since) - OLD) noteThere([{ tmdbId: t.id }]);
		// Without a date nobody knows yet whether it will be made at all. A date can still change, so what is only a little too old isn't noted. What an admin blocked stays away.
		if (isDealt(t.id) || !t.date || t.date.slice(0, 10) < row.since || blocked.some((b) => b.kind === 'movie' && b.id === t.id) || !rowOf(row.series)) continue;
		let profile = '';
		try {
			profile = await addByItself(t.id);
		} catch (error) {
			if (!(error instanceof ServiceError)) throw error;
			wrong ??= error;
			// Radarr can have taken it all the same. Without an answer to this either, the others wait for the next day too.
			await moviesThere();
			if (!isDealt(t.id)) continue;
		}
		noteThere([{ tmdbId: t.id }]);
		some = true;
		audit('Arrhouse', profile ? `Added ${t.title} to Radarr, in ${profile}, because ${row.name} is followed` : `${t.title} from ${row.name} is in Radarr`);
	}
	if (some) scanRadarrNow();
	if (wrong) throw wrong;
}

/** How often each series was turned off. Turning it on can take a while, and the last press counts. */
const offs = new Map<number, number>();

export function follow(user: SessionUser, id: number, on: boolean): Promise<{ ok: boolean; message: string }> {
	if (!on) {
		offs.set(id, (offs.get(id) ?? 0) + 1);
		// This needs nobody else, so it never waits for a look that is going on.
		const row = rowOf(id);
		// What was dealt with stays known, so turning it on again brings nothing back.
		db.prepare('DELETE FROM followed WHERE series = ?').run(id);
		if (row) audit(user.name, `Turned off new movies by themselves for ${row.name}`);
		return Promise.resolve({ ok: true, message: 'New movies aren’t added by themselves anymore.' });
	}
	const before = offs.get(id);
	const isOff = () => offs.get(id) !== before;
	const stopped = { ok: true, message: 'New movies aren’t added by themselves.' };
	return inTurn('follow', async () => {
		if (isOff()) return stopped;
		if (!connection('radarr')) return { ok: false, message: 'Radarr isn’t connected.' };
		if (rowOf(id)) return { ok: true, message: 'New movies are added by themselves.' };
		try {
			const { name } = await series(id);
			// The list is read first. Without it nobody knows what is there.
			await moviesThere();
			if (isOff()) return stopped;
			db.prepare("INSERT INTO followed (series, name, since, checked, problem) VALUES (?, ?, ?, 0, '')").run(id, name, today());
			audit(user.name, `Turned on new movies by themselves for ${name}`);
		} catch (error) {
			if (!(error instanceof ServiceError)) throw error;
			return { ok: false, message: 'That didn’t work, because the series can’t be looked up right now. Try again later.' };
		}
		const mine = rowOf(id);
		if (mine) await check(mine);
		if (isOff()) return stopped;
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
