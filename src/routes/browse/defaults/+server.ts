import { error, json } from '@sveltejs/kit';
import { defaultsForm } from '#lib/server/genre-defaults.ts';
import { seerrReady } from '#lib/server/services/seerr.ts';
import type { RequestHandler } from './$types';

/** What the popup with somebody's genre defaults begins with. */
export const GET: RequestHandler = async ({ locals }) => {
	if (!seerrReady()) error(404, 'Not found');
	return json(await defaultsForm(locals.user!));
};
