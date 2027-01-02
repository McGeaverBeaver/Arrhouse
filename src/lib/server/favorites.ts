import { PAGES, type PagedRow } from '#lib/home.ts';
import { MAX_FAVORITE, written, type Favorite } from '#lib/browse.ts';
import { readBrowse } from './browse.js';
import { db } from './db.js';
import { text } from './form.js';

/** Filters that people saved for themselves. Nobody else sees or changes them. */
const MOST = 30;
type Answer = { ok: boolean; message: string };
const no = (message: string): Answer => ({ ok: false, message });

export const favorites = (user: string, row: PagedRow) =>
	(db.prepare('SELECT id, name, query FROM favorites WHERE user_id = ? AND page = ?').all(user, row) as unknown as Favorite[]).map((f) => ({ ...f, query: written(readBrowse(new URL(`http://x/?${f.query}`), row)) })).sort((a, b) => a.name.localeCompare(b.name));

/** Of every page, for the rows on Home. */
export const allFavorites = (user: string): (Favorite & { page: PagedRow })[] =>
	(Object.keys(PAGES) as PagedRow[]).flatMap((page) => favorites(user, page).map((f) => ({ ...f, page }))).sort((a, b) => a.name.localeCompare(b.name));

function named(data: FormData, user: string, row: PagedRow, but: number): { name: string } | Answer {
	const name = text(data, 'name', MAX_FAVORITE);
	if (!name) return no('Give it a name.');
	if (favorites(user, row).some((f) => f.id !== but && f.name.toLowerCase() === name.toLowerCase())) return no('You already have one with that name.');
	return { name };
}

/** Saves a new one, or over the one in `over`. */
export function saveFavorite(data: FormData, user: string, row: PagedRow): Answer {
	const over = Number(text(data, 'over')) || 0;
	const got = named(data, user, row, over);
	if ('ok' in got) return got;
	const read = readBrowse(new URL(`http://x/?${text(data, 'query', 10_000)}`), row);
	const query = written(read);
	if (query === `kind=${read.kind}`) return no('Choose a filter first.');
	if (query.length > 10_000) return no('That’s too many filters.');
	if (over) {
		const { changes } = db.prepare('UPDATE favorites SET name = ?, query = ? WHERE id = ? AND user_id = ? AND page = ?').run(got.name, query, over, user, row);
		return changes ? { ok: true, message: 'Saved.' } : no('That one is gone. Save it as new.');
	}
	if (favorites(user, row).length >= MOST) return no(`You have ${MOST} already. Remove one first.`);
	db.prepare('INSERT INTO favorites (user_id, page, name, query) VALUES (?, ?, ?, ?)').run(user, row, got.name, query);
	return { ok: true, message: 'Saved.' };
}

export function renameFavorite(data: FormData, user: string, row: PagedRow): Answer {
	const id = Number(text(data, 'id')) || 0;
	const got = named(data, user, row, id);
	if ('ok' in got) return got;
	const { changes } = db.prepare('UPDATE favorites SET name = ? WHERE id = ? AND user_id = ? AND page = ?').run(got.name, id, user, row);
	return changes ? { ok: true, message: 'Saved.' } : no('That one is gone.');
}

/** Takes favorites that are gone off Home. Otherwise a new one could get the number of an old one, after a restore, and its place. */
export function dropGone() {
	const has = db.prepare('SELECT 1 FROM favorites WHERE id = ? AND user_id = ?');
	for (const { id, home_order } of db.prepare("SELECT id, home_order FROM users WHERE home_order LIKE '%fav%'").all() as { id: string; home_order: string }[]) {
		const kept = home_order.split(',').filter((row) => { const number = row.match(/^-?fav(\d+)/)?.[1]; return !number || has.get(Number(number), id); }).join(',');
		if (kept !== home_order) db.prepare('UPDATE users SET home_order = ? WHERE id = ?').run(kept, id);
	}
}

export function removeFavorite(data: FormData, user: string, row: PagedRow): Answer {
	db.prepare('DELETE FROM favorites WHERE id = ? AND user_id = ? AND page = ?').run(Number(text(data, 'id')) || 0, user, row);
	dropGone();
	return { ok: true, message: 'Removed.' };
}
