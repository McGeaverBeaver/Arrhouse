import { error, json } from '@sveltejs/kit';
import { takeTurn, testFiles, testOn } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
	if (!testOn()) error(404, 'The streaming test is off.');
	const turn = takeTurn(locals.user!.id);
	return json('ticket' in turn ? { ...turn, files: await testFiles() } : turn);
};
