import { error, json } from '@sveltejs/kit';
import { takeTurn, testOn } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ locals }) => {
	if (!testOn()) error(404, 'The streaming test is off.');
	return json(takeTurn(locals.user!.id));
};
