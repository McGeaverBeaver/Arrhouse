import { queueOf } from '#lib/rights.ts';
import { db, getSetting, setSetting } from './db.js';
import { tellEveryone } from './push.js';
import { fullDisks, stuckNow } from './services/activity.js';
import { connection } from './services/connections.js';
import { arrivedLately, syncStatus } from './services/media.js';
import { recordings } from './services/opendvr.js';
import { plural } from './text.js';

/** Messages for whoever runs the site, and the list of what is new. Each trouble is told once for as long as it lasts. */

const [HOUR, DAY] = [3_600_000, 86_400_000];
/** Much of what is stuck solves itself. */
const STUCK_FOR = HOUR;
/** With more at once, one message says how many. */
const MOST = 3;

/** What isn't named anymore may only be missing from one answer, so it's forgotten after this long. */
const FORGET = DAY;
/** A download can be solved and get stuck again on the same day. */
const FORGET_STUCK = HOUR;

interface Row { key: string; at: number; told: number; gone: number }
/** Writes down what is wrong now, forgets what is over, and gives what is wrong for so long and wasn't told yet. `sort` is how their keys begin, `over` are those that are surely solved, and `hold` keeps those of which nobody knows. */
function lasting(sort: string, now: string[], wait: number, { over = [], forget = FORGET, hold = () => false }: { over?: string[]; forget?: number; hold?: (key: string) => boolean } = {}): Set<string> {
	const add = db.prepare('INSERT OR IGNORE INTO troubles (key, at, told) VALUES (?, ?, 0)');
	const back = db.prepare('UPDATE troubles SET at = CASE told WHEN 0 THEN ? ELSE at END, gone = 0 WHERE key = ? AND gone > 0');
	for (const key of now) {
		back.run(Date.now(), sort + key);
		add.run(sort + key, Date.now());
	}
	const fresh = new Set<string>();
	for (const r of db.prepare('SELECT * FROM troubles WHERE key LIKE ?').all(`${sort}%`) as unknown as Row[]) {
		const key = r.key.slice(sort.length);
		if (now.includes(key)) {
			if (!r.told && Date.now() - r.at >= wait) fresh.add(key);
		} else if (over.includes(key) || (r.gone && Date.now() - r.gone >= forget && !hold(key))) db.prepare('DELETE FROM troubles WHERE key = ?').run(r.key);
		else if (!r.gone && !hold(key)) db.prepare('UPDATE troubles SET gone = ? WHERE key = ?').run(Date.now(), r.key);
	}
	return fresh;
}
/** Written down once there is somebody to tell, and before it is sent. False for what was told in the meantime. */
function telling(sort: string) {
	const mine = new Set<string>();
	return (key: string): boolean => mine.has(key) || (db.prepare('UPDATE troubles SET told = 1 WHERE key = ? AND told = 0').run(sort + key).changes > 0 && Boolean(mine.add(key)));
}

export async function tellAboutDownloads() {
	if (!connection('sonarr') && !connection('radarr')) return;
	const { jobs, fine, silent } = await stuckNow();
	// What is stuck in one that doesn't answer isn't over.
	const fresh = lasting('stuck ', jobs.map((j) => j.key), STUCK_FOR, { over: fine, forget: FORGET_STUCK, hold: (key) => silent.some((arr) => key.startsWith(`${arr}-`)) });
	const list = jobs.filter((j) => fresh.has(j.key));
	const tells = telling('stuck ');
	if (list.length) await tellEveryone('stuck', ({ user, rights }) => {
		const mine = list.filter((j) => queueOf(user.role === 'admin', rights).includes(j.arr) && tells(j.key));
		if (!mine.length) return [];
		if (mine.length > MOST) return [{ title: plural(mine.length, 'stuck download'), body: 'They need a look in Activity.', url: '/activity' }];
		return mine.map((j) => ({ title: j.title, body: 'The download is stuck.', url: '/activity' }));
	});
}
export async function tellAboutDisks() {
	if (!connection('sonarr') && !connection('radarr')) return;
	const full = await fullDisks();
	if (!full) return;
	// It counts as solved once there is clearly more room, so a disk around the limit isn't told again and again.
	const known = new Set((db.prepare("SELECT key FROM troubles WHERE key LIKE 'disk %'").all() as { key: string }[]).map((r) => r.key.slice(5)));
	const fresh = lasting('disk ', [...full.low, ...full.near.filter((key) => known.has(key))], 0, { over: full.fine });
	const tells = telling('disk ');
	if (fresh.size && full.note) await tellEveryone('disk', ({ user }) => (user.role === 'admin' && [...fresh].filter(tells).length ? [{ title: 'Disk almost full', body: `${full.note}.`, url: '/activity' }] : []));
}
export async function tellAboutRecordings() {
	const { list, at } = recordings();
	if (!connection('opendvr') || !at) return;
	const first = !getSetting('failed_seeded');
	const failed = list.filter((r) => r.status === 'failed');
	const fresh = lasting('recording ', failed.map((r) => r.id), 0);
	const tells = telling('recording ');
	if (first) {
		for (const key of fresh) tells(key);
		return setSetting('failed_seeded', '1');
	}
	// Anything older was there before, in another OpenDVR for example.
	const news = failed.filter((r) => fresh.has(r.id) && r.airingEnd * 1000 > Date.now() - DAY);
	if (news.length) await tellEveryone('failed', ({ rights }) => {
		const mine = rights.includes('tv') ? news.filter((r) => tells(r.id)) : [];
		if (mine.length > MOST) return [{ title: plural(mine.length, 'failed recording'), body: 'You can see them in Activity.', url: '/activity/tv' }];
		return mine.map((r) => ({ title: r.title, body: 'The recording failed.', url: '/activity/tv' }));
	});
}

/** Fridays at five in the afternoon, for whoever turned it on. When the site was off then, until the next day. */
export async function tellTheWeek(now = new Date()) {
	const friday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 2) % 7), 17);
	if (now < friday) friday.setDate(friday.getDate() - 7);
	const day = friday.toLocaleDateString('en-CA');
	// Without a fresh look at the library it waits for the next one.
	if (!syncStatus().at || syncStatus().error || +now - +friday > DAY || getSetting('week_told') >= day) return;
	setSetting('week_told', day);
	const since = Math.floor((+now - 7 * DAY) / 1000);
	await tellEveryone('week', async ({ sections }) => {
		const { movies, shows } = arrivedLately(await sections(), since);
		if (!movies.length && !shows.length) return [];
		const names = [...movies.slice(0, 2), ...shows.slice(0, 2)];
		const more = movies.length + shows.length - names.length;
		return [{ title: 'New this week', body: `${[movies.length && plural(movies.length, 'movie'), shows.length && `${plural(shows.length, 'show')} with new episodes`].filter(Boolean).join(', ')}: ${names.join(', ')}${more ? ` and ${more} more` : ''}.`, url: '/' }];
	});
}
