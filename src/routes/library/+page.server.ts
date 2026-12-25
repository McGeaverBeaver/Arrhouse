import { ServiceError } from '#lib/server/services/http.ts';
import { APP, libraryOn, look, readFilters } from '#lib/server/services/library.ts';
import type { PageServerLoad } from './$types';

/** hooks.server.ts lets only library managers through. */
export const load: PageServerLoad = async ({ url }) => {
	const on = libraryOn();
	const filters = readFilters(url);
	try {
		return { on, filters, app: APP[filters.kind], problem: '', shown: on[filters.kind] ? await look(filters) : null };
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return { on, filters, app: APP[filters.kind], problem: `${APP[filters.kind]} can’t be read. ${error.message}`, shown: null };
	}
};
