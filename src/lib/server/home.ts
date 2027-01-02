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
/** What everybody starts with. */
export const defaultOrder = () => ({ order: arrange(getSetting('home_order')), off: turnedOff(getSetting('home_order')) });
/** An empty order goes back to the one everybody gets. */
const saveOwnOrder = (user: SessionUser, order: string) => void db.prepare('UPDATE users SET home_order = ? WHERE id = ?').run(order, user.id);

/** Saves the order someone made for themselves. */
export async function saveOrder({ request, locals }: RequestEvent) {
	const user = locals.user!;
	if (user.kind === 'local') return fail(400, { ok: false, message: 'Sign in as yourself to arrange your Home.' });
	const data = await request.formData();
	if (data.get('for') === 'reset') {
		saveOwnOrder(user, '');
		return { ok: true, message: 'You have the default order again.' };
	}
	const sent = text(data, 'order', 3000);
	const mine = favoriteRows(user, sent);
	const ids = mine.map((f) => f.id);
	saveOwnOrder(user, toSave(arrange(sent, ids), turnedOff(sent, ids), Object.fromEntries(mine.map((f) => [f.id, f.shows]))));
	return { ok: true, message: 'Saved.' };
}
/** The same for everybody who didn't make one. Favorites belong to one person, so they are never in it. */
export async function saveDefault({ request, locals }: RequestEvent) {
	const sent = text(await request.formData(), 'order', 3000);
	const [order, off] = [arrange(sent), turnedOff(sent)];
	setSetting('home_order', toSave(order, off));
	audit(locals.user!.name, `Changed the default order of Home: ${order.map((id) => SECTIONS[id] + (off.includes(id) ? ' (off)' : '')).join(', ')}`);
	return { ok: true, message: 'Saved. People who chose their own order keep it.' };
}
