import { json } from '@sveltejs/kit';
import { suggest } from '#lib/server/find.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	return json(q ? await suggest(locals.user!, q, url.searchParams.has('more')) : [], { headers: { 'cache-control': 'private, no-store' } });
};
