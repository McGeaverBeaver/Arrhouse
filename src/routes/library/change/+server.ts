import { json } from '@sveltejs/kit';
import { kindsOf } from '#lib/rights.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { bulkChoices, changeSeveral, refuseKind, type Kind } from '#lib/server/services/library.ts';
import { MONITORS, OPTIONS, TAGS, WAITS, type Bulk, type BulkSet, type Option } from '#lib/types.ts';
import type { RequestHandler } from './$types';

const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 1e9;
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const one = <T extends object>(from: T, v: unknown): v is keyof T & string => typeof v === 'string' && Object.hasOwn(from, v);
/** Every part of it has to be right, or nothing is done. */
function readSet(kind: Kind, s: unknown): BulkSet | null {
	if (!object(s) || !Object.keys(s).length) return null;
	const fits: Record<keyof BulkSet, (v: unknown) => boolean> = {
		monitored: (v) => typeof v === 'boolean', monitors: (v) => kind === 'tv' && one(MONITORS, v), profile: whole,
		options: (v) => object(v) && Object.keys(v).length > 0 && Object.entries(v).every(([name, value]) => one(OPTIONS, name) && ((name as Option) === 'from') === (kind === 'movie') && one(OPTIONS[name], value)),
		folder: (v) => object(v) && typeof v.to === 'string' && v.to !== '' && typeof v.move === 'boolean',
		tags: (v) => object(v) && one(TAGS, v.how) && Array.isArray(v.ids) && v.ids.every(whole) && typeof v.add === 'string' && v.add.length <= 40 && (v.ids.length > 0 || (v.add.trim() !== '' && v.how !== 'remove')),
		cleanup: (v) => v === 'free' || v === 'protected' || WAITS.includes(v as number)
	};
	return Object.entries(s).every(([name, v]) => one(fits, name) && fits[name](v)) ? (s as BulkSet) : null;
}
function read(kind: Kind, b: Record<string, unknown>): Bulk | null {
	switch (b.do) {
		case 'set': {
			const set = readSet(kind, b.set);
			return set && { do: 'set', set };
		}
		case 'remove': return typeof b.files === 'boolean' ? { do: 'remove', files: b.files } : null;
		case 'search': case 'rename': case 'rescan': return { do: b.do };
		default: return null;
	}
}

/** What there is to choose from. */
export const GET: RequestHandler = async ({ url, locals }) => {
	const kind = url.searchParams.get('kind') === 'tv' ? 'tv' : 'movie';
	refuseKind(kindsOf(locals.rights), kind);
	try {
		return json(await bulkChoices(kind));
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return json({ message: error.message }, { status: 400 });
	}
};

/** Starts changing some titles at once. It goes on by itself, also when the page is closed. */
export const POST: RequestHandler = async ({ request, locals }) => {
	// Another site can't send this type without asking first, and it is never allowed.
	const body = request.headers.get('content-type')?.startsWith('application/json') ? await request.json().catch(() => null) : null;
	const change = object(body) && (body.kind === 'movie' || body.kind === 'tv') ? read(body.kind, body) : null;
	const ids: unknown = body?.ids;
	const titles: unknown = body?.titles;
	if (!change || !Array.isArray(ids) || !ids.every(whole) || new Set(ids).size !== ids.length
		|| !Array.isArray(titles) || titles.length !== ids.length || !titles.every((t) => typeof t === 'string'))
		return json({ message: 'That didn’t work. Reload the page and try again.' }, { status: 400 });
	refuseKind(kindsOf(locals.rights), body.kind);
	try {
		return json({ task: await changeSeveral(body.kind, ids, titles, change, locals.user!) });
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return json({ message: error.message }, { status: 400 });
	}
};
