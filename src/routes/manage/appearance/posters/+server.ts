import { json } from '@sveltejs/kit';
import { canHavePosters, tryPosters } from '#lib/server/posters.ts';

/** What the preview shows when the posters are turned on and not saved yet. */
export const GET = async () => json({ wall: canHavePosters() ? await tryPosters() : null }, { headers: { 'cache-control': 'no-store' } });
