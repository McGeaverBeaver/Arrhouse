import { fits } from '#lib/fits.ts';
import type { Leave, Role, Room, Rules } from '#lib/types.ts';
import { LEAVES } from '#lib/types.ts';
import { db, getSetting, setSetting } from './db.js';
import { approvesItself, followed, isAboveRules, permissionsFor, ruleOf } from './services/permissions.js';
import { sharesKnown } from './services/media.js';
import { accountFor, accounts, givePermissions, seerrReady, type Account, type Before, type Kind } from './services/seerr.js';
import { plural } from './text.js';

/** What an admin lets people do: one set for everyone, and another one for whoever needs it. Admins themselves have no limits. */

/** Until an admin decides something, Seerr does, and nobody gets a long show as a whole without a look at it. */
const OPEN: Rules = { apps: true, movies: 'seerr', shows: 'seerr', movieMax: 0, seasonMax: 0, showMax: 2, days: 30 };
const FREE: Rules = { ...OPEN, showMax: 0 };
const DAY = 86_400_000;

interface Person { id: string; name: string; email: string; role: Role; rules: string }
const parse = (json: string): Rules | null => (json ? { ...OPEN, ...(JSON.parse(json) as Partial<Rules>) } : null);

export const everyonesRules = (): Rules => parse(getSetting('rules')) ?? OPEN;
export const ownRules = (person: Pick<Person, 'rules'>) => parse(person.rules);

export function rulesFor(user: { id: string; role: Role }): Rules {
	if (user.role === 'admin') return FREE;
	const row = db.prepare('SELECT rules FROM users WHERE id = ?').get(user.id) as { rules: string } | undefined;
	return parse(row?.rules ?? '') ?? everyonesRules();
}

/** Reads the fields of the form. Null when something in it makes no sense. */
export function readRules(data: FormData): Rules | null {
	const leave = (name: string) => LEAVES.find((l) => l === data.get(name)) ?? null;
	const number = (name: string, empty: number, least: number, most: number) => {
		const said = String(data.get(name) ?? '').trim();
		const n = said === '' ? empty : Number(said);
		return Number.isInteger(n) && n >= least && n <= most ? n : null;
	};
	const [movies, shows]: (Leave | null)[] = [leave('movies'), leave('shows')];
	const [movieMax, seasonMax, days] = [number('movieMax', 0, 0, 999), number('seasonMax', 0, 0, 999), number('days', OPEN.days, 1, 365)];
	// A page from before this one existed doesn't send it.
	const showMax = data.has('showMax') ? number('showMax', 0, 0, 999) : OPEN.showMax;
	if (!movies || !shows || movieMax === null || seasonMax === null || showMax === null || days === null) return null;
	return { apps: data.has('apps'), movies, shows, movieMax, seasonMax, showMax, days };
}

export const saveEveryones = (rules: Rules) => setSetting('rules', JSON.stringify(rules));
export const saveOwn = (id: string, rules: Rules | null) => void db.prepare('UPDATE users SET rules = ? WHERE id = ?').run(rules ? JSON.stringify(rules) : '', id);

const NAMES: Record<Leave, string> = { seerr: 'as set in Seerr', no: 'can’t request', ask: 'needs approval', auto: 'approved automatically' };
/** Whether something can be approved by itself at all. */
const may = (leave: Leave) => leave === 'auto' || leave === 'seerr';
export function inWords(r: Rules): string {
	const most = [may(r.movies) && r.movieMax && plural(r.movieMax, 'movie'), may(r.shows) && r.seasonMax && plural(r.seasonMax, 'season'), may(r.shows) && r.showMax && `${plural(r.showMax, 'season')} of one show`].filter(Boolean);
	return [`Movies: ${NAMES[r.movies]}`, `Shows: ${NAMES[r.shows]}`, ...(most.length ? [`At most ${most.join(', ')} approved automatically in ${r.days === 1 ? 'a day' : `${r.days} days`}`] : []), ...(r.apps ? [] : ['No extra apps'])].join(' · ');
}

/** The same for a list, where there is little room. */
export function briefly(r: Rules): string {
	const days = r.days === 1 ? 'a day' : `${r.days} days`;
	const [movies, seasons] = [may(r.movies) && r.movieMax ? plural(r.movieMax, 'movie') : '', may(r.shows) && r.seasonMax ? plural(r.seasonMax, 'season') : ''];
	const say = (leave: Leave, most: string, one: string) =>
		most ? `${most} in ${days}` : { seerr: '', no: `No ${one} requests`, ask: `${one === 'movie' ? 'Movies' : 'Shows'} need approval`, auto: `${one === 'movie' ? 'Movies' : 'Shows'} approved automatically` }[leave];
	const all = r.movies === r.shows && !movies && !seasons ? { seerr: '', no: 'No requests', ask: 'Requests need approval', auto: 'Requests approved automatically' }[r.movies] : '';
	const both = movies && seasons ? `${movies} and ${seasons} in ${days}` : '';
	const one = may(r.shows) && r.showMax && r.showMax !== OPEN.showMax ? `${plural(r.showMax, 'season')} of one show` : '';
	return [...(all || both ? [all || both] : [say(r.movies, movies, 'movie'), say(r.shows, seasons, 'show')]), one, r.apps ? '' : 'No extra apps'].filter(Boolean).join(' · ') || 'Own limits';
}

// ---- Counting what was approved by itself.

export function used(userId: string, kind: Kind, days: number): number {
	const row = db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM approvals WHERE user_id = ? AND kind = ? AND at > ?').get(userId, kind, Date.now() - days * DAY) as { n: number };
	return row.n;
}

const before = (account: number) => db.prepare('SELECT permissions, given FROM seerr_before WHERE account = ?').get(account) as Before | undefined;
/**
 * How a request stands. `itself` is for when it can go through without an admin: by the rules here, or by what Seerr said
 * before this app took that over. `held` is for when not everything does. Then this app decides which part.
 */
export function standing(user: { role: Role; id: string }, account: Account, kind: Kind): { itself: boolean; held: boolean } {
	if (user.role === 'admin' || isAboveRules(account.permissions)) return { itself: true, held: false };
	const { leave, held } = ruleOf(rulesFor(user), kind);
	const was = before(account.id);
	return { itself: leave === 'auto' || (leave === 'seerr' && approvesItself(was ? followed(was.permissions, was.given, account.permissions) : account.permissions, kind)), held };
}

function pay(user: string, kind: Kind, n: number, tmdb = 0, seasons: number[] = []): { release: () => void } {
	db.prepare('DELETE FROM approvals WHERE at < ?').run(Date.now() - 366 * DAY);
	const { lastInsertRowid } = db.prepare('INSERT INTO approvals (user_id, kind, n, at, tmdb, seasons) VALUES (?, ?, ?, ?, ?, ?)').run(user, kind, n, Date.now(), tmdb, JSON.stringify(seasons));
	return { release: () => void db.prepare('DELETE FROM approvals WHERE id = ?').run(lastInsertRowid) };
}
/**
 * Takes room for one movie when it still fits. It is taken before anything is asked, so two requests at the same moment
 * can't both have the last place. Null means an admin has to look at it.
 */
export function takeMovie(user: { id: string; role: Role }): { release: () => void } | null {
	const { movieMax: most, days } = rulesFor(user);
	return most && used(user.id, 'movie', days) >= most ? null : pay(user.id, 'movie', 1);
}

/** The seasons of a show that were approved by themselves lately. */
const seasonsUsed = (user: string, tmdb: number, days: number) =>
	new Set((db.prepare("SELECT seasons FROM approvals WHERE user_id = ? AND kind = 'tv' AND tmdb = ? AND at > ?").all(user, tmdb, Date.now() - days * DAY) as { seasons: string }[]).flatMap((r) => JSON.parse(r.seasons) as number[]));
/** What is approved by itself of a show. */
export function roomFor(user: { id: string; role: Role }, account: Account, tmdb: number): Room {
	const { itself, held } = standing(user, account, 'tv');
	return held ? { ...roomHeld(user, tmdb), itself } : { itself, had: [], show: 0, left: null };
}
function roomHeld(user: { id: string; role: Role }, tmdb: number): Room {
	const { seasonMax, showMax, days } = rulesFor(user);
	return { itself: true, had: [...seasonsUsed(user.id, tmdb, days)], show: showMax, left: seasonMax ? seasonMax - used(user.id, 'tv', days) : null };
}
/** The same as for a movie, for some seasons. Null when none of them fits. */
export function takeSeasons(user: { id: string; role: Role }, tmdb: number, seasons: number[]): { fit: number[]; release: () => void } | null {
	const fit = fits(roomHeld(user, tmdb), seasons);
	return fit.length ? { fit, ...pay(user.id, 'tv', fit.length, tmdb, fit) } : null;
}

// ---- Seerr has to agree.

const decides = (r: Rules) => r.movies !== 'seerr' || r.shows !== 'seerr' || ruleOf(r, 'movie').held || ruleOf(r, 'tv').held;
/** Two people can share one account. Then the stricter of the two holds. */
const stricter = (a: Rules, b: Rules): Rules => {
	const order: Leave[] = ['no', 'ask', 'auto', 'seerr'];
	const first = (x: Leave, y: Leave) => (order.indexOf(x) <= order.indexOf(y) ? x : y);
	const least = (x: number, y: number) => (x && y ? Math.min(x, y) : x || y);
	return { ...a, movies: first(a.movies, b.movies), shows: first(a.shows, b.shows), movieMax: least(a.movieMax, b.movieMax), seasonMax: least(a.seasonMax, b.seasonMax), showMax: least(a.showMax, b.showMax) };
};

/** Makes Seerr's own permissions fit the rules, for one account or for all. Returns who was changed and what went wrong. */
export async function agreeWithSeerr(only?: number): Promise<{ changed: number; failed: number }> {
	const done = { changed: 0, failed: 0 };
	if (!seerrReady()) return done;
	const kept = new Map((db.prepare('SELECT account, permissions, given FROM seerr_before').all() as unknown as (Before & { account: number })[]).map(({ account, ...was }) => [account, was]));
	const people = (db.prepare("SELECT id, name, email, role, rules FROM users WHERE role != 'admin'").all() as unknown as Person[]).map((p) => ({ p, rules: rulesFor(p) }));
	if (!kept.size && !people.some((x) => decides(x.rules))) return done;
	const wanted = new Map<number, Rules>();
	for (const { p, rules } of people) {
		const account = await accountFor(p);
		if (account) wanted.set(account.id, wanted.has(account.id) ? stricter(wanted.get(account.id)!, rules) : rules);
	}
	const all = only === undefined ? new Set([...kept.keys(), ...[...wanted].filter(([, r]) => decides(r)).map(([id]) => id)]) : [only];
	for (const id of all) {
		const rules = wanted.get(id);
		try {
			const was = kept.get(id);
			// Whose account it is can't be told right now, so their limits stay.
			if (!rules && !sharesKnown()) continue;
			if (!(rules && decides(rules)) && !was) continue;
			// Most of them are fine as they are, and Seerr needn't be asked about each.
			const now = only === undefined ? (await accounts()).find((a) => a.id === id)?.permissions : undefined;
			if (rules && decides(rules) && now !== undefined && (!was || was.given === now) && permissionsFor(now, was?.permissions ?? now, rules) === now) continue;
			const did = await givePermissions(id, rules && decides(rules) ? rules : null, was, ({ permissions, given }) => {
				db.prepare('INSERT INTO seerr_before (account, permissions, given) VALUES (?, ?, ?) ON CONFLICT (account) DO UPDATE SET permissions = excluded.permissions, given = excluded.given').run(id, permissions, given);
			});
			if (!(rules && decides(rules))) db.prepare('DELETE FROM seerr_before WHERE account = ?').run(id);
			if (did) done.changed++;
		} catch (error) {
			done.failed++;
			console.error('Permissions in Seerr could not be changed:', error instanceof Error ? error.message : error);
		}
	}
	return done;
}

/** Seerr accounts that no one who signed in here uses, so nothing set here reaches them. */
export async function strangers(): Promise<Account[]> {
	const mine = new Set<number>();
	for (const p of db.prepare('SELECT id, email FROM users').all() as { id: string; email: string }[]) {
		const a = await accountFor(p);
		if (a) mine.add(a.id);
	}
	return (await accounts()).filter((a) => !mine.has(a.id));
}
