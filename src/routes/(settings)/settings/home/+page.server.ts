import { homeOrder, saveOrder } from '#lib/server/home.ts';
import { seesLeaving } from '#lib/server/services/activity.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { order, off, own, favorites } = homeOrder(locals.user!);
	// Local login has no account to keep an order for.
	// Only who manages titles has the row of what is about to leave.
	const there = (id: string) => id !== 'leaving' || seesLeaving(locals.rights);
	return { order: order.filter(there), off: off.filter(there), ownOrder: own, favorites, personal: locals.user!.kind !== 'local' };
};

export const actions: Actions = { order: saveOrder };
