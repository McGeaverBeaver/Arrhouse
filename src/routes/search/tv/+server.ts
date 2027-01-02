import { json } from '@sveltejs/kit';
import { mayAskTv, searchTv } from '#lib/server/tv-requests.ts';
import { connection } from '#lib/server/services/connections.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import type { RequestHandler } from './$types';

/** What the TV guide has. The page asks for it once the titles are there, because OpenDVR can need a while. */
export const GET: RequestHandler = async ({ url, locals }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const answer = (shows: object[], may = '') => json({ shows, may }, { headers: { 'cache-control': 'private, no-store' } });
	if (q.length < 2 || !connection('opendvr')) return answer([]);
	try {
		return answer(await searchTv(q), locals.rights.includes('tv') ? 'record' : (await mayAskTv(locals.user!)) ? 'ask' : '');
	} catch (error) {
		// The search goes on without it.
		if (!(error instanceof ServiceError)) throw error;
		return answer([]);
	}
};
