import { fail, type RequestEvent } from '@sveltejs/kit';
import type { SessionUser } from '#lib/types.ts';
import { arrange, SECTIONS, showsIn, toSave, turnedOff, type FavoriteId, type FavoriteRow } from '#lib/home.ts';
import { allFavorites } from './favorites.js';
import { kindsFor } from './browse.js';
import { audit, db, getSetting, setSetting } from './db.js';
import { text } from './form.js';

const ownOrder = (user: SessionUser) => (db.prepare('SELECT home_order FROM users WHERE id = ?').get(user.id) as { home_order: string } | undefined)?.home_order ?? '';

export function homeOrder(user: SessionUser) {
	const own = ownOrder(user);
	const saved = own || getSetting('home_order');
	const favorites = favoriteRows(user, own);
	const ids = favorites.map((f) => f.id);
	return { order: arrange(saved, ids), off: turnedOff(saved, ids), own: own !== '', favorites };
}
/** The favorites of this person, each with what its row can show and what they chose. */
function favoriteRows(user: SessionUser, saved: string): FavoriteRow[] {
	// Local login has no account to keep them for.
	if (user.kind === 'local') return [];
	return allFavorites(user.id).map((f) => {
		const id: FavoriteId = `fav${f.id}`;
		const { movie, tv, began, why } = kindsFor(f.page, f.query);
		const may = { movie, tv };
		const said = showsIn(saved, id);
		const shows = said ? { movie: said.movie && movie, tv: said.tv && tv } : null;
		// It was changed since, and doesn't work for that anymore.
		return { id, name: f.name, may, why, shows: shows && (shows.movie || shows.tv) ? shows : { movie: began !== 'tv' && movie, tv: began !== 'movie' && tv } };
	});
}
/** An empty order goes back to the one everybody gets. */
const saveOwnOrder = (user: SessionUser, order: string) => void db.prepare('UPDATE users SET home_order = ? WHERE id = ?').run(order, user.id);
const saveSharedOrder = (order: string) => setSetting('home_order', order);

/** Saves the order someone made, for themselves or for everyone. */
export async function saveOrder({ request, locals }: RequestEvent) {
	const user = locals.user!;
	const data = await request.formData();
	const sent = text(data, 'order', 3000);
	const off = turnedOff(sent);
	const order = toSave(arrange(sent), off);
	const mine = favoriteRows(user, sent);
	const ids = mine.map((f) => f.id);
	const own = toSave(arrange(sent, ids), turnedOff(sent, ids), Object.fromEntries(mine.map((f) => [f.id, f.shows])));
	switch (data.get('for')) {
		case 'reset':
			saveOwnOrder(user, '');
			return { ok: true, message: 'You have the default order again.' };
		case 'everyone':
			if (user.role !== 'admin') return fail(403, { ok: false, message: 'Only admins can change the default order.' });
			saveSharedOrder(order);
			// Otherwise an older order of their own would hide what they just chose. Rows of their own favorites need one, and stay.
			saveOwnOrder(user, mine.some((f) => !turnedOff(sent, ids).includes(f.id)) ? own : '');
			audit(user.name, `Changed the default order of Home: ${arrange(order).map((id) => SECTIONS[id] + (off.includes(id) ? ' (off)' : '')).join(', ')}`);
			return { ok: true, message: 'Saved. People who chose their own order keep it.' };
		default:
			saveOwnOrder(user, own);
			return { ok: true, message: 'Saved. Only your Home changed.' };
	}
}
