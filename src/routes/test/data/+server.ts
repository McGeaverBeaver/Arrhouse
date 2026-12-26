import { dataFor } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

const OPEN = { 'access-control-allow-origin': '*' };
export const GET: RequestHandler = ({ url }) => {
	const part = url.searchParams.get('part');
	const data = part === 'burst' || part === 'steady' ? dataFor(url.searchParams.get('ticket') ?? '', part) : null;
	if (!data) return new Response(null, { status: 403, headers: OPEN });
	// Nothing on the way should keep it, hold it back or change it.
	return new Response(data, { headers: { ...OPEN, 'content-type': 'application/octet-stream', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' } });
};
