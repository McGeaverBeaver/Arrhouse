import { error, json } from '@sveltejs/kit';
import { askerFor, seriesFor } from '#lib/server/requests.ts';
import type { RequestHandler } from './$types';

/** The movies of a series, and how many of them this person can ask for now. */
export const GET: RequestHandler = async ({ params, locals }) => {
	if (!/^[1-9]\d{0,8}$/.test(params.id)) error(404, 'We couldn’t find that series.');
	return json(await seriesFor(Number(params.id), locals.user!, await askerFor(locals.user!)).catch(() => error(502, 'We can’t look that up right now.')), { headers: { 'cache-control': 'private, no-store' } });
};
