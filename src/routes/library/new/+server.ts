import { json } from '@sveltejs/kit';
import { newTitles, readFilters } from '#lib/server/services/library.ts';
import type { RequestHandler } from './$types';

/** What can be added, for what was typed in the Library. It comes after the page, because it asks TMDB and TheTVDB. */
export const GET: RequestHandler = async ({ url }) => json(await newTitles(readFilters(url)), { headers: { 'cache-control': 'private, no-store' } });
