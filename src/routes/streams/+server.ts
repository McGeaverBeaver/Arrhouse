import { json } from '@sveltejs/kit';
import { inActivity } from '#lib/rights.ts';
import { attentionCount } from '#lib/server/attention.ts';
import { watching } from '#lib/server/services/streams.ts';
import type { RequestHandler } from './$types';

/** For the counts in the top menu, for everyone who is signed in. What someone gets to know is decided in watching(). */
export const GET: RequestHandler = async ({ locals }) => json({ ...(await watching(locals.user!)), ...((inActivity(locals.user!.role === 'admin', locals.rights) || locals.rights.includes('tv')) && { attention: attentionCount(locals) }) });
