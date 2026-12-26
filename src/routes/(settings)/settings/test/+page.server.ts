import { redirect } from '@sveltejs/kit';
import { directAddress, services, testOn } from '#lib/server/tester.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	if (!testOn()) redirect(303, '/settings');
	return { places: services().filter((s) => s.on).map(({ name, url }) => ({ name, url })), direct: directAddress() };
};
