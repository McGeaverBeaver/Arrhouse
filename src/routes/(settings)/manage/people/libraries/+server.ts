import { json } from '@sveltejs/kit';
import { serverName } from '#lib/server/services/connections.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { shelves } from '#lib/server/services/invites.ts';
import type { RequestHandler } from './$types';

/** What someone can be invited to. For admins only, which hooks.server.ts sees to. */
export const GET: RequestHandler = async () => {
	const headers = { 'cache-control': 'no-store' };
	try {
		return json({ list: await shelves() }, { headers });
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return json({ message: `${serverName()} isn’t answering right now.` }, { status: 502, headers });
	}
};
