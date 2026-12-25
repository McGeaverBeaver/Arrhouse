import { homeOrder, saveOrder } from '#lib/server/home.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { order, off, own } = homeOrder(locals.user!);
	// The emergency sign-in has no account to keep an order for.
	return { order, off, ownOrder: own, personal: locals.user!.kind !== 'local' };
};

export const actions: Actions = { order: saveOrder };
