import { json, type RequestEvent } from '@sveltejs/kit';
import { kindsOf, queueOf } from '#lib/rights.ts';
import { audit } from '#lib/server/db.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { change, cleanupOf, episodes, managed, past, releases, renames, watchedOf, type Manager } from '#lib/server/services/manage.ts';
import { WAITS, type Change, type Part, type Step } from '#lib/types.ts';

/** For the Manage panel of a title. Like everything under /manage, hooks.server.ts lets only library managers through. Whether it's their kind of title is checked in manage.ts. */
const managerOf = ({ user, rights }: App.Locals): Manager => ({ ...user!, kinds: kindsOf(rights), queue: queueOf(user!.role === 'admin', rights) });

const STEPS: Step[] = ['pause', 'resume', 'up', 'again', 'remove', 'import'];
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e9;
const no = (message: string, status = 400) => json({ message }, { status });

async function answer(work: () => Promise<unknown>) {
	try {
		return json(await work(), { headers: { 'cache-control': 'no-store' } });
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return no(error.message);
	}
}

function part(season: unknown, episode: unknown): Part | null {
	if (season === undefined) return episode === undefined ? {} : null;
	if (!whole(season) || !(episode === undefined || whole(episode))) return null;
	return episode === undefined ? { season } : { season, episode };
}

/** Only exactly these are let through, because some of them delete files. */
function read(b: Record<string, unknown>): Change | null {
	const p = part(b.season, b.episode);
	if (!p) return null;
	switch (b.do) {
		case 'profile': return whole(b.profile) ? { do: 'profile', profile: b.profile } : null;
		case 'monitor': return typeof b.on === 'boolean' ? { do: 'monitor', on: b.on, ...p } : null;
		case 'search': return { do: 'search', ...p };
		case 'files': return { do: 'files', ...p };
		case 'fix': return { do: 'fix', ...p };
		case 'download': return typeof b.id === 'string' && STEPS.includes(b.what as Step) ? { do: 'download', id: b.id, what: b.what as Step } : null;
		case 'get': return typeof b.list === 'string' && whole(b.n) ? { do: 'get', list: b.list, n: b.n } : null;
		case 'remove': return whole(b.id) && typeof b.files === 'boolean' ? { do: 'remove', id: b.id, files: b.files } : null;
		case 'protect': return typeof b.on === 'boolean' ? { do: 'protect', on: b.on } : null;
		case 'leave': return WAITS.includes(b.days as number) ? { do: 'leave', days: b.days as number } : null;
		case 'stay': return { do: 'stay' };
		case 'rename': return { do: 'rename' };
		case 'rescan': return { do: 'rescan' };
		default: return null;
	}
}

export const GET = ({ params, url, locals }: RequestEvent<{ key: string }>) => {
	const number = (name: string) => (url.searchParams.has(name) ? Number(url.searchParams.get(name) || NaN) : undefined);
	const p = part(number('season'), number('episode'));
	if (!p) return no('That didn’t work. Reload the page and try again.');
	const what = url.searchParams.get('get');
	return answer(async () =>
		what === 'releases' ? releases(params.key, p, managerOf(locals))
		: what === 'episodes' && p.season !== undefined ? { episodes: await episodes(params.key, p.season, managerOf(locals)) }
		: what === 'watched' ? { watched: await watchedOf(params.key, managerOf(locals)) }
		: what === 'renames' ? { renames: await renames(params.key, managerOf(locals)) }
		: what === 'past' ? { past: await past(params.key, managerOf(locals)) }
		: what === 'cleanup' ? { cleanup: await cleanupOf(params.key, managerOf(locals)) }
		: managed(params.key, managerOf(locals))
	);
};

export const POST = async ({ params, request, locals }: RequestEvent<{ key: string }>) => {
	// Another site can't send this type without asking first, and it is never allowed.
	if (!request.headers.get('content-type')?.startsWith('application/json')) return no('That didn’t work. Reload the page and try again.', 415);
	const body = await request.json().catch(() => null);
	const c = body && typeof body === 'object' ? read(body) : null;
	if (!c) return no('That didn’t work. Reload the page and try again.');
	return answer(async () => {
		const done = await change(params.key, c, managerOf(locals));
		audit(locals.user!.name, done.log);
		return { message: done.message };
	});
};
