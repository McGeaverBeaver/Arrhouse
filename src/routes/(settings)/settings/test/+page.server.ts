import { redirect } from '@sveltejs/kit';
import { atHome } from '#lib/server/limits.ts';
import { places, results, testOn } from '#lib/server/tester.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	if (!testOn()) redirect(303, '/settings');
	return { places: await places(), atHome: atHome(event), mine: results(undefined, 1, event.locals.user!.id) };
};
