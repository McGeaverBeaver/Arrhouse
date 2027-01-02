import type { SessionUser, TaskLine } from '#lib/types.ts';
import { mayManage } from '#lib/rights.ts';
import { audit, db } from './db.js';
import { stillMay } from './sessions.js';
import { read, send, type Arr } from './services/arr.js';
import { connection } from './services/connections.js';
import { ServiceError } from './services/http.js';
import { seconds } from './services/recent.js';
import { inTurn } from './turns.js';

/**
 * Long jobs for Radarr and Sonarr. They run here and not in a browser, so the page can be closed. A job goes part by part:
 * between two parts it can be stopped, and it's looked at whether whoever started it still may do this. A job that a
 * restart cut off is never begun again by itself, because it may be one that deletes.
 */
type Kind = 'movie' | 'tv';
type State = TaskLine['state'];
/**
 * `run` answers with the number of a command when the part is only over once that has ended. It calls `sent` right before it
 * changes something, with how many: when no answer comes, those may have been done.
 */
export interface Part { size: number; run: (sent: (count: number) => void) => Promise<number | void> }
export interface Job {
	kind: Kind; /** Such as "Delete 568 movies". */ name: string; total: number; parts: Part[];
	/** What is said when all of it is done, such as how many there were. */ end: () => string;
	/** For the record of changes, about what is done so far. Left out when it's in there already. */ log?: (done: number) => string;
	/** When a part breaks off halfway: what was changed in it, for the note and for the record. Empty when that was nothing. */ half?: () => { note: string; log: string } | null;
	/** Which title it's about, such as "sonarr-12". */ about?: string;
	/** Waits for the ones before it of the same kind. */ queue?: boolean;
	/** Nothing is said when it went well. */ quiet?: boolean;
	after?: () => void;
}
interface Row { id: number; user_id: string; who: string; kind: Kind; about: string; name: string; total: number; done: number; /** Asked for, and not answered yet. */ trying: number; state: State; note: string; log: string; at: number; ended: number }
interface Running { stop: boolean; wake: () => void; command: number }

const ARR: Record<Kind, Arr> = { movie: 'radarr', tv: 'sonarr' };
const APP: Record<Kind, string> = { movie: 'Radarr', tv: 'Sonarr' };
const MOST = 20;
const MINUTE = 60_000;
const OPEN = "('waiting', 'running')";
const going = new Map<number, Running>();

const get = (id: number) => db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Row | undefined;
const end = (id: number, state: State, note: string) => void db.prepare('UPDATE tasks SET state = ?, note = ?, ended = ? WHERE id = ?').run(state, note, Date.now(), id);
const soFar = (t: Row) => `${t.done} of ${t.total}`;
/** Nobody may think that those are still there. */
const maybe = ({ done, trying }: Row) => `${trying > 1 ? `Up to ${trying}` : 'One'}${done ? ' more may be done too' : ' may be done'}.`;
/** Whether it may have been done all the same. A refusal says no, and one that nobody listened to was never heard. */
function unanswered(error: unknown) {
	if (!(error instanceof ServiceError)) return true;
	const code = String((error.cause as { cause?: { code?: unknown } } | undefined)?.cause?.code ?? '');
	// Those come from something in between, which stopped waiting.
	if (error.status === 502 || error.status === 504) return true;
	return !error.status && !['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(code);
}

/** After a start. Whatever was going on has ended with the last one. */
export function endCutTasks() {
	for (const t of db.prepare(`SELECT * FROM tasks WHERE state IN ${OPEN}`).all() as unknown as Row[]) {
		end(t.id, 'failed', `Arrhouse restarted after ${soFar(t)}. ${t.trying ? maybe(t) : 'The rest wasn’t done.'}`);
		if (t.log) audit(t.who, t.trying ? `${t.log}. ${maybe(t)}` : t.log);
	}
}

/** The command has ended, or isn't known anymore. A search takes as long as the indexers do. */
async function ended(arr: Arr, mine: Running) {
	const until = Date.now() + seconds(15 * 60);
	for (let silent = 0; !mine.stop && silent < 3 && Date.now() < until; ) {
		await new Promise<void>((done) => {
			const timer = setTimeout(done, seconds(3));
			mine.wake = () => (clearTimeout(timer), done());
		});
		if (mine.stop) break;
		const now = await read<{ status?: string }>(arr, `/command/${mine.command}`, {}, 10_000).catch((error) => (error instanceof ServiceError && error.status === 404 ? { status: 'gone' } : null));
		if (!now) silent++;
		else if (!['queued', 'started'].includes(now.status ?? '')) return;
		else silent = 0;
	}
}

async function work(id: number, job: Job, mine: Running, from: string) {
	const arr = ARR[job.kind];
	// It was stopped while it waited, and has ended already.
	if (mine.stop) return job.after?.();
	let t = get(id)!;
	// The numbers belong to that one alone.
	const same = () => {
		if (connection(arr)?.url !== from) throw new ServiceError(`${APP[job.kind]} was connected anew.`);
	};
	const sent = (trying: number) => {
		same();
		t = { ...t, trying };
		// What a restart would leave in the record. Before the first part is done there is only its name.
		db.prepare('UPDATE tasks SET trying = ?, log = ? WHERE id = ?').run(trying, t.log || (job.log ? `${t.name}, cut off` : ''), id);
	};
	try {
		db.prepare("UPDATE tasks SET state = 'running' WHERE id = ?").run(id);
		let taken = false;
		for (const part of job.parts) {
			if (mine.stop) break;
			if (!(await stillMay(t.user_id, job.kind))) throw new ServiceError(`${t.who} may not do this anymore.`);
			same();
			if (mine.stop) break;
			mine.command = (await part.run(sent)) || 0;
			if (mine.command) await ended(arr, mine);
			// One that still waits there can be taken back. One that is going on can't.
			if (mine.stop && mine.command) taken = await send(arr, 'DELETE', `/command/${mine.command}`, {}).then(() => true, () => false);
			if (taken) break;
			t = { ...t, done: t.done + part.size, trying: 0, log: job.log?.(t.done + part.size) ?? '' };
			db.prepare('UPDATE tasks SET done = ?, trying = 0, log = ? WHERE id = ?').run(t.done, t.log, id);
		}
		if (t.done < t.total) end(id, 'stopped', `Stopped after ${soFar(t)}.${mine.command && !taken ? ` ${APP[job.kind]} finishes what it’s on.` : ''}`);
		else if (mine.stop && mine.command && !taken) end(id, 'stopped', `${APP[job.kind]} was already on the last part, and finishes it.`);
		else if (job.quiet) db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
		else end(id, 'done', job.end());
	} catch (error) {
		if (!(error instanceof ServiceError)) console.error('A task failed:', error);
		const lost = t.trying > 0 && unanswered(error);
		const half = job.half?.();
		if (half) t.log = t.log && t.done ? `${t.log}. ${half.log}` : half.log;
		if (lost && job.log) t.log = `${t.log || `${t.name}, cut off`}. ${maybe(t)}`;
		end(id, 'failed', `${half ? `${t.done ? `${soFar(t)} done, and partly` : 'Partly done'}: ${half.note}` : `${soFar(t)} done`}. ${lost ? `${maybe(t)} ` : ''}${error instanceof ServiceError ? error.message : 'Then something went wrong.'}`);
	} finally {
		going.delete(id);
		if (t.log) audit(t.who, t.log);
		job.after?.();
	}
}

/** Answers with its number. It goes on by itself from here. */
export function startTask(user: Pick<SessionUser, 'id' | 'name'>, job: Job): number {
	if (going.size >= MOST) throw new ServiceError('There are too many tasks already. Wait for one to finish.');
	db.prepare(`DELETE FROM tasks WHERE state NOT IN ${OPEN} AND ended < ?`).run(Date.now() - 7 * 1440 * MINUTE);
	const { lastInsertRowid } = db.prepare("INSERT INTO tasks (user_id, who, kind, about, name, total, state, at) VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?)").run(user.id, user.name, job.kind, job.about ?? '', job.name, job.total, Date.now());
	const id = Number(lastInsertRowid);
	const mine: Running = { stop: false, wake: () => {}, command: 0 };
	going.set(id, mine);
	const from = connection(ARR[job.kind])!.url;
	const run = () => work(id, job, mine, from);
	void (job.queue ? inTurn(`tasks-${job.kind}`, run) : run());
	return id;
}
/** Does the first part right away, so a refusal is the answer to the press, and leaves the rest to a task. */
export async function startWithFirst(user: Pick<SessionUser, 'id' | 'name'>, job: Job): Promise<number> {
	const first = await job.parts[0].run(() => {});
	return startTask(user, { ...job, parts: [{ ...job.parts[0], run: async (sent) => (sent(job.parts[0].size), first) }, ...job.parts.slice(1)] });
}

const may = ({ user, rights }: Pick<App.Locals, 'user' | 'rights'>, t: Row) => user!.role === 'admin' || mayManage(rights, t.kind);

/** What is going on, and how the last ones ended. One that went well is gone after ten minutes, the others stay for a day. */
export function tasksFor(locals: Pick<App.Locals, 'user' | 'rights'>): TaskLine[] {
	const now = Date.now();
	const rows = db.prepare(`SELECT * FROM tasks WHERE state IN ${OPEN} OR ended > ? ORDER BY state IN ${OPEN} DESC, id DESC`).all(now - 1440 * MINUTE) as unknown as Row[];
	return rows.filter((t) => may(locals, t) && (t.state !== 'done' || t.ended > now - 10 * MINUTE)).slice(0, 30).map((t) => {
		const stopping = going.get(t.id)?.stop ?? false;
		const open = t.state === 'waiting' || t.state === 'running';
		const note = !open ? t.note : stopping ? 'Stopping…' : t.state === 'waiting' ? 'Waits for the one before it' : t.total > 1 ? `${soFar(t)} done` : 'Running';
		return { id: t.id, name: t.name, about: t.about, state: t.state, done: t.done, total: t.total, note, stopping, who: locals.user!.role === 'admin' && t.user_id !== locals.user!.id ? t.who : '' };
	});
}

/** Whether there was something to stop. What is being done at this moment is still finished. */
export function stopTask(locals: Pick<App.Locals, 'user' | 'rights'>, id: number): boolean {
	const [t, mine] = [get(id), going.get(id)];
	if (!t || !mine || !may(locals, t)) return false;
	mine.stop = true;
	mine.wake();
	if (t.state === 'waiting') {
		end(id, 'stopped', 'Stopped before it began.');
		going.delete(id);
	}
	return true;
}
/** Takes one that has ended off the list. */
export function clearTask(locals: Pick<App.Locals, 'user' | 'rights'>, id: number): boolean {
	const t = get(id);
	if (!t || going.has(id) || !may(locals, t)) return false;
	return db.prepare('DELETE FROM tasks WHERE id = ?').run(id).changes > 0;
}
