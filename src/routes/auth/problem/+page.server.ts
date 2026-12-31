import { settingUp } from '#lib/server/first.ts';
import { roleName } from '#lib/server/roles.ts';
import { takeNote } from '#lib/server/flash.ts';
import type { PageServerLoad } from './$types';

interface Problem { why: string; account?: string; groups?: string[]; role?: string | null; renewable?: boolean; test?: boolean }

export const load: PageServerLoad = ({ cookies, url, locals }) => {
	const p = takeNote<Problem>(cookies, url.protocol === 'https:', 'problem', true);
	return { setup: settingUp() && locals.user?.kind === 'local', why: p?.why ?? 'expired', account: p?.account ?? '', groups: p?.groups ?? [], role: p?.role ?? null, roleName: p?.role ? roleName(p.role) : '', renewable: p?.renewable ?? false, test: p?.test ?? false };
};
