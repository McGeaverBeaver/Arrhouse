import { json } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { mediaServer, serverName } from '#lib/server/services/connections.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { lastWatchedBy } from '#lib/server/services/history.ts';
import type { RequestHandler } from './$types';

/** What someone watched is for admins only, also when somebody else may manage people. hooks.server.ts sees to that. */
export const GET: RequestHandler = async ({ url }) => {
	const user = db.prepare('SELECT id, email FROM users WHERE id = ?').get(url.searchParams.get('who') ?? '') as { id: string; email: string } | undefined;
	const say = (message: string, status: number) => json({ message }, { status, headers: { 'cache-control': 'no-store' } });
	if (!user) return say('That person isn’t here anymore.', 404);
	try {
		const list = await lastWatchedBy(user);
		return list ? json({ list }, { headers: { 'cache-control': 'no-store' } }) : say(`No ${serverName()} account matches, so this isn’t known.`, 200);
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return say(`${mediaServer() === 'jellyfin' ? 'Jellyfin' : 'Tautulli'} isn’t answering right now.`, 502);
	}
};
