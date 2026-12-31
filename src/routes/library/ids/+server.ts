import { json } from '@sveltejs/kit';
import { kindsOf } from '#lib/rights.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { idsOf, readFilters } from '#lib/server/services/library.ts';
import type { RequestHandler } from './$types';

/** Everything the filters show, for "Select all". */
export const GET: RequestHandler = async ({ url, locals }) => {
	try {
		return json({ ids: await idsOf(readFilters(url, kindsOf(locals.rights))) });
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return json({ message: error.message }, { status: 400 });
	}
};
