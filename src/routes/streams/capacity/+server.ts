import { json } from '@sveltejs/kit';
import { freshCapacity } from '#lib/server/services/capacity.ts';
import type { RequestHandler } from './$types';

/** For a gauge that is open, for everyone who is signed in. What someone gets to know is decided in capacity(). */
export const GET: RequestHandler = async ({ locals, url }) => json(await freshCapacity(locals.user!.role === 'admin', url.searchParams.has('now')));
