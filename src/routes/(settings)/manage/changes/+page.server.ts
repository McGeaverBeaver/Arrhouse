import { changes } from '#lib/server/changes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const before = Number(url.searchParams.get('before')) || 0;
	return { q, before, ...changes(q, before) };
};
