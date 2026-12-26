import { changes, KINDS } from '#lib/server/changes.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
	const before = Number(url.searchParams.get('before')) || 0;
	const kind = KINDS.find((k) => k === url.searchParams.get('kind')) ?? '';
	return { q, before, kind, kinds: KINDS, ...changes(q, before, kind) };
};
