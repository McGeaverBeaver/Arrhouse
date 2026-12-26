import { error, json } from '@sveltejs/kit';
import { hasTurn, serverRuns } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

/** Whether Plex or Jellyfin answers this site. For whoever is testing and couldn't reach it. */
export const GET: RequestHandler = async ({ url }) => {
	if (!hasTurn(url.searchParams.get('ticket') ?? '')) error(403, 'That test is over.');
	return json({ runs: await serverRuns() });
};
