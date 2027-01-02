import type { Waits } from '#lib/types.ts';
import { db } from './db.js';
import type { Request } from './services/seerr.js';
import { plural } from './text.js';

/** After some days of waiting, whoever asked can remind those who approve requests, and then again after as many days. */

const DAY = 86_400_000;
const EVERY = 3 * DAY;
/** Another Seerr counts from one again, so the title has to be the same too. */
const titleOf = (r: Request) => `${r.type}-${r.media.tmdbId}`;
const last = (r: Request) => (db.prepare('SELECT at FROM reminders WHERE request = ? AND title = ?').get(r.id, titleOf(r)) as { at: number } | undefined)?.at ?? 0;
/** "today", "yesterday" or "2 days ago", by the date here. */
function day(at: number): string {
	const start = (time: number) => new Date(time).setHours(0, 0, 0, 0);
	const n = Math.round((start(Date.now()) - start(at)) / DAY);
	return n < 1 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

export const daysWaiting = (r: Request) => plural(Math.floor((Date.now() - Date.parse(r.createdAt)) / DAY), 'day');
export const isLate = (r: Request) => Date.now() - Date.parse(r.createdAt) > EVERY;
/** What whoever asked sees about one that waits. */
export function waitsFor(r: Request): Waits | null {
	if (!isLate(r)) return null;
	const at = last(r);
	const remind = Date.now() - at > EVERY;
	return { days: daysWaiting(r), remind, sent: remind ? '' : `Reminder sent ${day(at)}` };
}
/** What those who approve see. */
export const remindedOn = (r: Request) => (last(r) ? `Reminded you ${day(last(r))}` : '');
export function setReminded(r: Request) {
	db.prepare('DELETE FROM reminders WHERE at < ?').run(Date.now() - 366 * DAY);
	db.prepare('INSERT OR REPLACE INTO reminders (request, title, at) VALUES (?, ?, ?)').run(r.id, titleOf(r), Date.now());
}
