import { error, json } from '@sveltejs/kit';
import { searchKeywords, searchStudios, seerrReady } from '#lib/server/services/seerr.ts';
import type { RequestHandler } from './$types';

/** Studios and keywords by name, for the filters. */
export const GET: RequestHandler = async ({ url }) => {
	if (!seerrReady()) error(404, 'Not found');
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 60);
	if (q.length < 2) return json([]);
	try {
		return json((await (url.searchParams.get('what') === 'studio' ? searchStudios(q) : searchKeywords(q))).slice(0, 12).map(({ id, name }) => ({ id, name })));
	} catch {
		error(502, 'We can’t look that up right now.');
	}
};
