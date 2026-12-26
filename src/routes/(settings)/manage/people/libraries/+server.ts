import { error, json } from '@sveltejs/kit';
import { serverName } from '#lib/server/services/connections.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { shelves } from '#lib/server/services/invites.ts';
import type { RequestHandler } from './$types';

/** What someone can be invited to. The People part, which hooks.server.ts asks for, can go to someone who isn't an admin. */
export const GET: RequestHandler = async ({ locals }) => {
	if (locals.user?.role !== 'admin') error(403, 'This page is for admins.');
	const headers = { 'cache-control': 'no-store' };
	try {
		return json({ list: await shelves() }, { headers });
	} catch (problem) {
		if (!(problem instanceof ServiceError)) throw problem;
		return json({ message: `${serverName()} isn’t answering right now.` }, { status: 502, headers });
	}
};
