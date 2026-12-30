import { connection, NO_LOGIN } from './connections.js';
import { join, request, ServiceError } from './http.js';
import { recent } from './recent.js';
import { pace, type Downloader, type Slot } from './slots.js';

/** Numbers over 32 bits come in two halves. */
type Halves<N extends string> = Record<`${N}Lo` | `${N}Hi`, number>;
interface Group extends Halves<'FileSize'>, Halves<'RemainingSize'>, Halves<'PausedSize'> {
	NZBID: number; NZBName: string; Status: string; MaxPriority: number; Parameters?: { Name: string; Value: unknown }[];
}
interface Status { DownloadPaused: boolean; DownloadRate: number; DownloadRateLo?: number; DownloadRateHi?: number }

/** After a wrong password it hangs up without saying so, and the next question on that line would be lost. */
const HANG_UP = { connection: 'close' };

const NOT_IT = 'Something answered, but not NZBGet. Check the address and port.';
const whole = (lo = 0, hi = 0) => (hi >>> 0) * 2 ** 32 + (lo >>> 0);

async function ask<T>(url: string, key: string, method: string, params: unknown[] = []): Promise<T> {
	const headers: Record<string, string> = { ...HANG_UP, accept: 'application/json', 'content-type': 'application/json' };
	if (key !== NO_LOGIN) headers.authorization = `Basic ${Buffer.from(key).toString('base64')}`;
	let said: string;
	try {
		said = await (await request(join(url, '/jsonrpc'), headers, 5000, { method: 'POST', body: JSON.stringify({ method, params, id: 1 }) })).text();
	} catch (error) {
		if (error instanceof ServiceError && [401, 403].includes(error.status))
			throw new ServiceError(key === NO_LOGIN ? 'It asks for a username and password.' : 'It answered, but it did not accept the username and password.', error.status);
		throw error;
	}
	let answer: { result?: T; error?: { message?: unknown } | null };
	try {
		// Anything can be at the address, also something that says only null.
		answer = Object(JSON.parse(said)) as typeof answer;
	} catch {
		throw new ServiceError(NOT_IT);
	}
	if (answer.error) throw new ServiceError(`NZBGet said: ${String(answer.error.message ?? 'no').slice(0, 200)}`);
	if (answer.result === undefined) throw new ServiceError(NOT_IT);
	return answer.result;
}

export async function tryNzbget(url: string, key: string): Promise<string> {
	const version = await ask<unknown>(url, key, 'version');
	// Someone who may only add downloads gets this far, but not into the list.
	if (typeof version !== 'string' || !Array.isArray(await ask(url, key, 'listgroups', [0]))) throw new ServiceError(NOT_IT);
	return `Connected, version ${version}.`;
}

/** Whether NZBGet is there. It says its name to anyone, also when it wants a password first. */
export async function isNzbget(url: string, timeout: number): Promise<boolean> {
	try {
		const r = await fetch(join(url, '/jsonrpc/version'), { headers: HANG_UP, redirect: 'manual', signal: AbortSignal.timeout(timeout) });
		void r.body?.cancel();
		return /^nzbget/i.test(r.headers.get('server') ?? '') || /realm="?nzbget/i.test(r.headers.get('www-authenticate') ?? '');
	} catch {
		return false;
	}
}

async function call<T>(method: string, params: unknown[] = []): Promise<T> {
	const c = connection('nzbget');
	if (!c) throw new ServiceError('NZBGet is not connected.');
	return ask<T>(c.url, c.key, method, params);
}
async function act(method: string, params: unknown[] = []) {
	if ((await call<unknown>(method, params)) !== true) throw new ServiceError('NZBGet didn’t do that. The download may be finished already.');
}
const edit = (command: string, id: string, param = '') => act('editqueue', [command, param, [Number(id)]]);

/** The rest are being checked and unpacked. Sonarr and Radarr have those as downloaded. */
const STATES: Record<string, Slot['state']> = { QUEUED: 'waiting', PAUSED: 'paused', DOWNLOADING: 'downloading', FETCHING: 'downloading' };

/** NZBGet lists them in one order, and takes those with a higher priority first. */
const inOrder = (groups: Group[]) => groups.filter((g) => Object.hasOwn(STATES, g.Status)).sort((a, b) => b.MaxPriority - a.MaxPriority);

export const nzbget: Downloader = {
	queue: recent(async () => {
		if (!connection('nzbget')) return null;
		const [status, groups] = await Promise.all([call<Status>('status'), call<Group[]>('listgroups', [0])]);
		const speed = status.DownloadRateLo === undefined ? status.DownloadRate : whole(status.DownloadRateLo, status.DownloadRateHi);
		let before = 0;
		return {
			paused: status.DownloadPaused, speed,
			slots: inOrder(groups).slice(0, 200).map((g) => {
				const state = STATES[g.Status];
				// Files for repairs wait on pause, and are left out until they are needed.
				const aside = state === 'paused' ? 0 : whole(g.PausedSizeLo, g.PausedSizeHi);
				const [size, left] = [whole(g.FileSizeLo, g.FileSizeHi) - aside, whole(g.RemainingSizeLo, g.RemainingSizeHi) - aside];
				if (state !== 'paused') before += left;
				const theirs = g.Parameters?.find((p) => p.Name === 'drone')?.Value;
				return {
					id: String(g.NZBID), download: theirs ? String(theirs) : String(g.NZBID), name: g.NZBName, state, size, left,
					percent: size > 0 ? Math.trunc((1 - left / size) * 100) : 0, minutes: state !== 'paused' && speed > 0 ? before / speed / 60 : NaN
				};
			})
		};
	}, pace),
	pauseAll: (paused) => act(paused ? 'pausedownload' : 'resumedownload'),
	pauseOne: (id, paused) => edit(paused ? 'GroupPause' : 'GroupResume', id),
	removeOne: (id) => edit('GroupFinalDelete', id),
	async moveTo(id, place) {
		const groups = await call<Group[]>('listgroups', [0]);
		const [from, to] = [id, place].map((n) => groups.findIndex((g) => String(g.NZBID) === n));
		if (from < 0 || to < 0) throw new ServiceError('NZBGet doesn’t have that download anymore.');
		if (groups[from].MaxPriority !== groups[to].MaxPriority) await edit('GroupSetPriority', id, String(groups[to].MaxPriority));
		if (to < from) await edit('GroupMoveOffset', id, String(to - from));
	}
};
