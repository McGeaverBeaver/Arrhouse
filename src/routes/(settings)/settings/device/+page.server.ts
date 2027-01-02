import { tilesFor } from '#lib/server/tiles.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => ({ natives: tilesFor(locals.user!).map((t) => t.native) });
