import { db } from './db.js';

/** The record of who changed what. Nothing is ever left out of it: the same change made again is one line that opens. */
export interface Change { id: number; kind: Kind; who: string; title: string; detail: string; /** The newest. */ time: string; /** Every one of them, newest first. */ times: string[] }
export interface Day { name: string; date: string; changes: Change[] }
interface Row { id: number; at: number; who: string; action: string }

/** What a change is about. */
export const KINDS = ['Requests', 'Library', 'People', 'Apps', 'Connections', 'Settings'] as const;
export type Kind = (typeof KINDS)[number];

/**
 * Told from how the sentence starts or ends, because every one is written by this app, also years ago. Names and titles
 * stand in the middle. What is about a title is Library, and so is anything new that has no line here.
 */
const TELLS: [Exclude<Kind, 'Library'>, RegExp][] = [
	['Requests', /^((Approved|Declined|Retried) the request for |Got .+ approved automatically$|(Fixed|Dismissed) the problem )/],
	['Apps', /^((Added|Changed|Removed) the app |Arranged the Apps page|Changed the (default )?order of the (menu|apps))/],
	['Connections', /^((Saved|Removed) the .+ connection$|Connected Plex by signing in$|Changed the media server to )|(in|out of) the streaming test$|^(Gave the streaming test an address |Let the streaming test go )|^Turned the streaming test (on|off)$/],
	['Settings', /^(Turned (signing in with|looking|on looking|off looking|on automatic|automatic)|Changed (the appearance|which authentik|the authentik|the sign-in|automatic backups|the default order of Home)|Went back to the original (logo|background)|Downloaded a backup|Made a backup|Restored the backup|A backup didn’t work|Finished setting up|Signed in after the backup)/],
	['People', /^(Signed in |Invited .+ to Plex, with |Made a Jellyfin account for |Made .+ (a library manager$|(a viewer|an admin|family) when signing in)|Gave .+ the role .+ for signing in |(Added|Renamed|Removed) the role |The role |Let .+ manage |(Linked|Unlinked) .+ (to|from) |Set .+ to match (Plex|Seerr) by email$|Changed what .+ may do\. |(Connected|Disconnected) their )|( is no longer a library manager| no longer manages any of the site’s settings| may do the same as everyone| is the owner now)$/]
];
export const kindOf = (action: string): Kind => TELLS.find(([, tell]) => tell.test(action))?.[0] ?? 'Library';
db.function('kind_of', { deterministic: true }, (action) => kindOf(String(action)));

const PAGE = 100;
const time = (at: number, seconds = false) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) });

function dayOf(at: number): { name: string; date: string } {
	const [then, now] = [new Date(at), new Date()];
	const ago = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime()) / 86_400_000);
	const date = then.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
	return { name: ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : then.toLocaleDateString('en-US', { weekday: 'long' }), date };
}

export function changes(search: string, before: number, kind: Kind | '' = ''): { days: Day[]; older: number; count: number } {
	const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
	const WHERE = "(who LIKE ? ESCAPE '\\' OR action LIKE ? ESCAPE '\\') AND (? = '' OR kind_of(action) = ?)";
	const rows = db.prepare(`SELECT id, at, who, action FROM audit WHERE ${WHERE} AND id < ? ORDER BY id DESC LIMIT ?`).all(like, like, kind, kind, before || Number.MAX_SAFE_INTEGER, PAGE + 1) as unknown as Row[];
	const { count } = db.prepare(`SELECT COUNT(*) AS count FROM audit WHERE ${WHERE}`).get(like, like, kind, kind) as { count: number };
	const more = rows.length > PAGE;
	const days: Day[] = [];
	let last: Row | undefined;
	for (const r of rows.slice(0, PAGE)) {
		const day = dayOf(r.at);
		if (days.at(-1)?.date !== day.date) {
			days.push({ ...day, changes: [] });
			last = undefined;
		}
		const list = days.at(-1)!.changes;
		if (last?.who === r.who && last.action === r.action) list.at(-1)!.times.push(time(r.at, true));
		else {
			// Titles of movies have colons and full stops too, so only these two are taken apart.
			const [, title, detail] = r.action.match(/^(.+)\. (Movies: .+)$/s) ?? r.action.match(/^(Changed the default order of Home): (.+)$/s) ?? ['', r.action, ''];
			list.push({ id: r.id, kind: kindOf(r.action), who: r.who, title, detail, time: time(r.at), times: [time(r.at, true)] });
		}
		last = r;
	}
	return { days, older: more ? rows[PAGE - 1].id : 0, count };
}
