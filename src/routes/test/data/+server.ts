import { dataFor, endOf } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

const OPEN = { 'access-control-allow-origin': '*' };
export const GET: RequestHandler = ({ url, platform }) => {
	const part = url.searchParams.get('part');
	const ticket = url.searchParams.get('ticket') ?? '';
	const data = part === 'burst' || part === 'steady' ? dataFor(ticket, part) : null;
	if (!data) return new Response(null, { status: 403, headers: OPEN });
	// A browser that stops reading, but stays, would hold on to this. The connection is only for this answer, so it can be cut.
	const { socket } = platform!.req;
	const cut = setTimeout(() => socket.destroy(), endOf(ticket) - Date.now()).unref();
	socket.once('close', () => clearTimeout(cut));
	// Nothing on the way should keep it, hold it back or change it.
	return new Response(data, { headers: { ...OPEN, 'content-type': 'application/octet-stream', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no', connection: 'close' } });
};
