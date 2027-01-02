import { defaultOrder, saveDefault } from '#lib/server/home.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => defaultOrder();
export const actions: Actions = { order: saveDefault };
