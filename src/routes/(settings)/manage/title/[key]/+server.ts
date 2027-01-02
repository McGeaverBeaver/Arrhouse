import { json, type RequestEvent } from '@sveltejs/kit';
import { audit } from '#lib/server/db.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { change, choices, cleanupOf, episodes, managed, managerOf, past, releases, renames, strays, watchedOf } from '#lib/server/services/manage.ts';
import { MONITORS, LONGEST_WAIT, OPTIONS, type Change, type Monitors, type Option, type Part, type Step } from '#lib/types.ts';

/** For the Manage panel of a title. Like everything under /manage, hooks.server.ts lets only library managers through. Whether it's their kind of title is checked in manage.ts. */
const STEPS: Step[] = ['pause', 'resume', 'up', 'again', 'remove', 'import'];
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e9;
/** Numbers, each once, and not more than somebody can mean. */
const wholes = (v: unknown, most = 2000): v is number[] => Array.isArray(v) && v.length <= most && v.every(whole) && new Set(v).size === v.length;
const isOne = <K extends string>(list: Record<K, unknown>, v: unknown): v is K => typeof v === 'string' && Object.hasOwn(list, v);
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
	if (!p || !(b.also === undefined || wholes(b.also))) return null;
	const also = (b.also as number[] | undefined) ?? [];
	const copy = typeof b.copy === 'string' && b.copy.length <= 100 ? { copy: b.copy } : {};
	switch (b.do) {
		case 'profile': return whole(b.profile) ? { do: 'profile', profile: b.profile } : null;
		case 'monitor': return typeof b.on === 'boolean' ? { do: 'monitor', on: b.on, ...p } : null;
		case 'search': return { do: 'search', ...p };
		case 'files': return { do: 'files', ...p, also };
		case 'fix': return { do: 'fix', ...p, also };
		case 'download': return typeof b.id === 'string' && STEPS.includes(b.what as Step) ? { do: 'download', id: b.id, what: b.what as Step } : null;
		case 'get': return typeof b.list === 'string' && whole(b.n) ? { do: 'get', list: b.list, n: b.n } : null;
		case 'remove': return whole(b.id) && typeof b.files === 'boolean' ? { do: 'remove', id: b.id, files: b.files } : null;
		case 'protect': return typeof b.on === 'boolean' ? { do: 'protect', on: b.on, ...copy } : null;
		case 'leave': return Number.isInteger(b.days) && (b.days as number) >= 1 && (b.days as number) <= LONGEST_WAIT ? { do: 'leave', days: b.days as number, ...copy } : null;
		case 'stay': return { do: 'stay', ...copy };
		case 'rename': return { do: 'rename', ...(p.season !== undefined && { season: p.season }) };
		case 'missing': return { do: 'missing' };
		case 'monitors': return isOne<Monitors>(MONITORS, b.how) ? { do: 'monitors', how: b.how } : null;
		case 'option': return isOne<Option>(OPTIONS, b.name) && isOne(OPTIONS[b.name] as Record<string, string>, b.value) ? { do: 'option', name: b.name, value: b.value } : null;
		case 'folder': return typeof b.to === 'string' && typeof b.move === 'boolean' ? { do: 'folder', to: b.to, move: b.move } : null;
		case 'tags': return wholes(b.tags, 200) && typeof b.add === 'string' && b.add.length <= 100 ? { do: 'tags', tags: b.tags, add: b.add } : null;
		case 'details': return whole(b.file) && whole(b.quality) && wholes(b.languages, 50) ? { do: 'details', file: b.file, quality: b.quality, languages: b.languages } : null;
		case 'many': return wholes(b.episodes) && (b.what === 'search' || b.what === 'on' || b.what === 'off' || b.what === 'files') ? { do: 'many', episodes: b.episodes, what: b.what, also } : null;
		case 'add': {
			const files = Array.isArray(b.files) && b.files.length > 0 && b.files.length <= 300 ? (b.files as Record<string, unknown>[]) : [];
			const ok = files.filter((f): f is { n: number; episodes: number[] } => f !== null && typeof f === 'object' && whole(f.n) && wholes(f.episodes, 50)).map(({ n, episodes }) => ({ n, episodes }));
			return typeof b.list === 'string' && ok.length && ok.length === files.length && new Set(ok.map((f) => f.n)).size === ok.length ? { do: 'add', list: b.list, files: ok } : null;
		}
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
		: what === 'renames' ? { renames: await renames(params.key, p, managerOf(locals)) }
		: what === 'past' ? { past: await past(params.key, p, managerOf(locals)) }
		: what === 'choices' ? choices(params.key, managerOf(locals))
		: what === 'strays' ? strays(params.key, managerOf(locals))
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
		// A task writes down by itself how far it got.
		if (done.log) audit(locals.user!.name, done.log);
		return { message: done.message };
	});
};
