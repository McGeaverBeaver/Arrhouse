import { fail, type RequestEvent } from '@sveltejs/kit';
import type { SessionUser } from '#lib/types.ts';
import { arrange, SECTIONS, toSave, turnedOff } from '#lib/home.ts';
import { audit, db, getSetting, setSetting } from './db.js';
import { text } from './form.js';

const ownOrder = (user: SessionUser) => (db.prepare('SELECT home_order FROM users WHERE id = ?').get(user.id) as { home_order: string } | undefined)?.home_order ?? '';

export function homeOrder(user: SessionUser) {
	const own = ownOrder(user);
	const saved = own || getSetting('home_order');
	return { order: arrange(saved), off: turnedOff(saved), own: own !== '' };
}
/** An empty order goes back to the one everybody gets. */
const saveOwnOrder = (user: SessionUser, order: string) => void db.prepare('UPDATE users SET home_order = ? WHERE id = ?').run(order, user.id);
const saveSharedOrder = (order: string) => setSetting('home_order', order);

/** Saves the order someone made, for themselves or for everyone. */
export async function saveOrder({ request, locals }: RequestEvent) {
	const user = locals.user!;
	const data = await request.formData();
	const sent = text(data, 'order', 300);
	const off = turnedOff(sent);
	const order = toSave(arrange(sent), off);
	switch (data.get('for')) {
		case 'reset':
			saveOwnOrder(user, '');
			return { ok: true, message: 'You have the default order again.' };
		case 'everyone':
			if (user.role !== 'admin') return fail(403, { ok: false, message: 'Only admins can change the default order.' });
			saveSharedOrder(order);
			// Otherwise an older order of their own would hide what they just chose.
			saveOwnOrder(user, '');
			audit(user.name, `Changed the default order of Home: ${arrange(order).map((id) => SECTIONS[id] + (off.includes(id) ? ' (off)' : '')).join(', ')}`);
			return { ok: true, message: 'Saved. People who chose their own order keep it.' };
		default:
			saveOwnOrder(user, order);
			return { ok: true, message: 'Saved. Only your Home changed.' };
	}
}
