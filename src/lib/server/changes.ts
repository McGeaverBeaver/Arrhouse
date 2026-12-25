import { db } from './db.js';

/** The record of who changed what. Nothing is ever left out of it: the same change made again is one line that opens. */
export interface Change { id: number; who: string; title: string; detail: string; /** The newest. */ time: string; /** Every one of them, newest first. */ times: string[] }
export interface Day { name: string; changes: Change[] }
interface Row { id: number; at: number; who: string; action: string }

const PAGE = 100;
const time = (at: number, seconds = false) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });

function dayOf(at: number): string {
	const [then, now] = [new Date(at), new Date()];
	const ago = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime()) / 86_400_000);
	const date = then.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
	return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : date;
}

export function changes(search: string, before: number): { days: Day[]; older: number; count: number } {
	const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
	const WHERE = "(who LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\')";
	const rows = db.prepare(`SELECT id, at, who, action FROM audit WHERE ${WHERE} AND id < ? ORDER BY id DESC LIMIT ?`).all(like, like, before || Number.MAX_SAFE_INTEGER, PAGE + 1) as unknown as Row[];
	const { count } = db.prepare(`SELECT COUNT(*) AS count FROM audit WHERE ${WHERE}`).get(like, like) as { count: number };
	const more = rows.length > PAGE;
	const days: Day[] = [];
	let last: Row | undefined;
	for (const r of rows.slice(0, PAGE)) {
		const name = dayOf(r.at);
		if (days.at(-1)?.name !== name) {
			days.push({ name, changes: [] });
			last = undefined;
		}
		const list = days.at(-1)!.changes;
		if (last?.who === r.who && last.action === r.action) list.at(-1)!.times.push(time(r.at, true));
		else {
			// Titles of movies have colons and full stops too, so only these two are taken apart.
			const [, title, detail] = r.action.match(/^(.+)\. (Movies: .+)$/s) ?? r.action.match(/^(Changed the default order of Home): (.+)$/s) ?? ['', r.action, ''];
			list.push({ id: r.id, who: r.who, title, detail, time: time(r.at), times: [time(r.at, true)] });
		}
		last = r;
	}
	return { days, older: more ? rows[PAGE - 1].id : 0, count };
}
