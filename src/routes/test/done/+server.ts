import { error, json } from '@sveltejs/kit';
import { goodFacts } from '#lib/plays.ts';
import { capacity } from '#lib/server/services/capacity.ts';
import { atHome } from '#lib/server/limits.ts';
import { deviceOf, endTurn, goodOutcome, health, logWhy, PRETEND, saveResult } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async (event) => {
	const { request, locals } = event;
	if (!request.headers.get('content-type')?.startsWith('application/json')) error(415, 'Send JSON.');
	const said = await request.json().catch(() => null);
	// Only at the end of a test, once.
	if (!endTurn(String(said?.ticket ?? ''), locals.user!.id)) error(403, 'That test is over.');
	const outcome = goodOutcome(said.outcome);
	if (outcome && !PRETEND) saveResult(locals.user!, atHome(event), deviceOf(request.headers.get('user-agent') ?? ''), outcome, Array.isArray(said.missing) ? said.missing.map(String).slice(0, 20) : [], said.relay === true, said.plex === true, goodFacts(said.facts));
	if (outcome && !PRETEND) logWhy(said.why);
	const admin = locals.user!.role === 'admin';
	const [plex, left] = await Promise.all([health(), capacity(admin)]);
	// Why is for admins, and so are the numbers behind the bandwidth that is left.
	return json({ health: plex && { healthy: plex.healthy, ...(admin && plex.why && { why: plex.why }) }, capacity: plex && left });
};
