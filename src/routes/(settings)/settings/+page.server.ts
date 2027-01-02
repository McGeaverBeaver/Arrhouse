import { tally } from '#lib/server/requests.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => ({ tally: tally(locals.user!).catch(() => null) });
