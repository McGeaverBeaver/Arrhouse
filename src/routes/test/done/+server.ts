import { error, json } from '@sveltejs/kit';
import { goodFacts } from '#lib/plays.ts';
import { atHome } from '#lib/server/limits.ts';
import { deviceOf, endTurn, goodOutcome, logWhy, PRETEND, saveResult } from '#lib/server/tester.ts';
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
	return json({ ok: true });
};
