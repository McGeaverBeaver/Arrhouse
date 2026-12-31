import { analytics } from '#lib/server/analytics.ts';
import type { PageServerLoad } from './$types';

/** Nothing here waits, because Tautulli can take a while. */
export const load: PageServerLoad = ({ locals }) => analytics(locals.user!);
