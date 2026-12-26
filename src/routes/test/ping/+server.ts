import { hasTurn } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => new Response(null, { status: hasTurn(url.searchParams.get('ticket') ?? '') ? 204 : 403, headers: { 'cache-control': 'no-store' } });
