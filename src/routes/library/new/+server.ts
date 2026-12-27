import { json } from '@sveltejs/kit';
import { foldersOf, newTitles, readFilters } from '#lib/server/services/library.ts';
import type { RequestHandler } from './$types';

/** What can be added, for what was typed in the Library. It comes after the page, and movies and shows apart, because it can take long. */
export const GET: RequestHandler = async ({ url }) => {
	const filters = readFilters(url);
	return json(url.searchParams.has('folders') ? await foldersOf(filters.kind) : await newTitles(filters, !url.searchParams.has('other')), { headers: { 'cache-control': 'private, no-store' } });
};
