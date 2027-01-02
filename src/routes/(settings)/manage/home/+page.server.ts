import { defaultOrder, saveDefault } from '#lib/server/home.ts';
import { connection } from '#lib/server/services/connections.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { order, off } = defaultOrder();
	const there = (id: string) => id !== 'leaving' || connection('prunerrxt') !== null;
	return { order: order.filter(there), off: off.filter(there) };
};
export const actions: Actions = { order: saveDefault };
