import { json } from '@sveltejs/kit';
import { kindsOf } from '#lib/rights.ts';
import { audit } from '#lib/server/db.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { changeSeveral, refuseKind } from '#lib/server/services/library.ts';
import type { Bulk } from '#lib/types.ts';
import type { RequestHandler } from './$types';

const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 1e9;
function read(b: Record<string, unknown>): Bulk | null {
	switch (b.do) {
		case 'monitor': return typeof b.on === 'boolean' ? { do: 'monitor', on: b.on } : null;
		case 'profile': return whole(b.profile) ? { do: 'profile', profile: b.profile } : null;
		case 'remove': return typeof b.files === 'boolean' ? { do: 'remove', files: b.files } : null;
		case 'search': case 'rename': case 'rescan': return { do: b.do };
		default: return null;
	}
}

/** Changes some titles at once. A longer list comes in several calls. */
export const POST: RequestHandler = async ({ request, locals }) => {
	// Another site can't send this type without asking first, and it is never allowed.
	const body = request.headers.get('content-type')?.startsWith('application/json') ? await request.json().catch(() => null) : null;
	const change = body && typeof body === 'object' ? read(body) : null;
	const ids: unknown = body?.ids;
	const titles: unknown = body?.titles;
	if (!change || (body.kind !== 'movie' && body.kind !== 'tv') || !Array.isArray(ids) || !ids.every(whole) || new Set(ids).size !== ids.length
		|| !Array.isArray(titles) || titles.length !== ids.length || !titles.every((t) => typeof t === 'string'))
		return json({ message: 'That didn’t work. Reload the page and try again.' }, { status: 400 });
	refuseKind(kindsOf(locals.rights), body.kind);
	try {
		const { done, log } = await changeSeveral(body.kind, ids, titles, change);
		audit(locals.user!.name, log);
		return json({ done });
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return json({ message: error.message }, { status: 400 });
	}
};
