import { error, json } from '@sveltejs/kit';
import { channels } from '#lib/server/services/running.ts';
import { searchAll, searchKeywords, searchStudios, seerrReady } from '#lib/server/services/seerr.ts';
import type { RequestHandler } from './$types';

/** Studios, channels, people and keywords by name, for the filters. */
export const GET: RequestHandler = async ({ url }) => {
	if (!seerrReady()) error(404, 'Not found');
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 60);
	const what = url.searchParams.get('what');
	if (what === 'channel') return json(channels(q).slice(0, 12));
	if (q.length < 2) return json([]);
	try {
		return json((await (what === 'studio' ? searchStudios(q) : what === 'person' ? searchAll(q).then((a) => a.people) : searchKeywords(q))).slice(0, 12).map(({ id, name }) => ({ id, name })));
	} catch {
		error(502, 'We can’t look that up right now.');
	}
};
