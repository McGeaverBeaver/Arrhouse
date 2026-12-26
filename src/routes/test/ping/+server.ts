import { hasTurn } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

/** Open to anyone with a ticket, because the address that skips the proxy is another site to the browser, which sends no cookies there. */
export const GET: RequestHandler = ({ url }) => new Response(null, { status: hasTurn(url.searchParams.get('ticket') ?? '') ? 204 : 403, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });
