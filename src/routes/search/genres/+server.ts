import { json } from '@sveltejs/kit';
import { genresOf, seerrReady } from '#lib/server/services/seerr.ts';
import type { RequestHandler } from './$types';

/** For the search box, before anything is typed. */
export const GET: RequestHandler = async () => {
	const [movie, tv] = seerrReady() ? await Promise.all((['movie', 'tv'] as const).map((kind) => genresOf(kind).catch(() => []))) : [[], []];
	return json({ movie, tv });
};
