import type { Leave, Role, Rules } from '#lib/types.ts';
import { LEAVES } from '#lib/types.ts';
import { db, getSetting, setSetting } from './db.js';
import { ruleOf } from './services/permissions.js';
import { sharesKnown } from './services/media.js';
import { accountFor, accounts, givePermissions, seerrReady, type Account, type Kind } from './services/seerr.js';

/** What an admin lets people do: one set for everyone, and another one for whoever needs it. Admins themselves have no limits. */

/** Until an admin decides something, everything is as it was. */
const OPEN: Rules = { apps: true, movies: 'seerr', shows: 'seerr', movieMax: 0, seasonMax: 0, days: 30 };
const DAY = 86_400_000;

interface Person { id: string; name: string; email: string; role: Role; rules: string }
const parse = (json: string): Rules | null => (json ? { ...OPEN, ...(JSON.parse(json) as Partial<Rules>) } : null);

export const everyonesRules = (): Rules => parse(getSetting('rules')) ?? OPEN;
export const ownRules = (person: Pick<Person, 'rules'>) => parse(person.rules);

export function rulesFor(user: { id: string; role: Role }): Rules {
	if (user.role === 'admin') return OPEN;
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
	if (!movies || !shows || movieMax === null || seasonMax === null || days === null) return null;
	return { apps: data.has('apps'), movies, shows, movieMax: movies === 'auto' ? movieMax : 0, seasonMax: shows === 'auto' ? seasonMax : 0, days };
}

export const saveEveryones = (rules: Rules) => setSetting('rules', JSON.stringify(rules));
export const saveOwn = (id: string, rules: Rules | null) => void db.prepare('UPDATE users SET rules = ? WHERE id = ?').run(rules ? JSON.stringify(rules) : '', id);

const NAMES: Record<Leave, string> = { seerr: 'as set in Seerr', no: 'can’t request', ask: 'needs approval', auto: 'approved automatically' };
export function inWords(r: Rules): string {
	const most = (n: number, unit: string) => (n ? `, up to ${n} ${n === 1 ? unit : `${unit}s`} in ${r.days === 1 ? 'a day' : `${r.days} days`}` : '');
	return [`Movies: ${NAMES[r.movies]}${most(r.movieMax, 'movie')}`, `Shows: ${NAMES[r.shows]}${most(r.seasonMax, 'season')}`, ...(r.apps ? [] : ['No extra apps'])].join(' · ');
}

/** The same for a list, where there is little room. */
export function briefly(r: Rules): string {
	const days = r.days === 1 ? 'a day' : `${r.days} days`;
	const say = (leave: Leave, most: number, one: string) =>
		({ seerr: '', no: `No ${one} requests`, ask: `${one === 'movie' ? 'Movies' : 'Shows'} need approval`, auto: most ? `${most} ${one === 'movie' ? (most === 1 ? 'movie' : 'movies') : most === 1 ? 'season' : 'seasons'} in ${days}` : `${one === 'movie' ? 'Movies' : 'Shows'} approved automatically` })[leave];
	const all = r.movies === r.shows && r.movieMax + r.seasonMax === 0 ? { seerr: '', no: 'No requests', ask: 'Requests need approval', auto: 'Requests approved automatically' }[r.movies] : '';
	const both = r.movies === 'auto' && r.shows === 'auto' && r.movieMax && r.seasonMax ? `${r.movieMax} ${r.movieMax === 1 ? 'movie' : 'movies'} and ${r.seasonMax} ${r.seasonMax === 1 ? 'season' : 'seasons'} in ${days}` : '';
	return [...(all || both ? [all || both] : [say(r.movies, r.movieMax, 'movie'), say(r.shows, r.seasonMax, 'show')]), r.apps ? '' : 'No extra apps'].filter(Boolean).join(' · ') || 'Own limits';
}

// ---- Counting what was approved by itself.

export function used(userId: string, kind: Kind, days: number): number {
	const row = db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM approvals WHERE user_id = ? AND kind = ? AND at > ?').get(userId, kind, Date.now() - days * DAY) as { n: number };
	return row.n;
}

/**
 * Takes room for one movie, or for some seasons, when that still fits. It is taken before anything is asked, so two
 * requests at the same moment can't both have the last place. Null means an admin has to look at it.
 */
export function takeRoom(user: { id: string; role: Role }, kind: Kind, n: number): { release: () => void } | null {
	const rules = rulesFor(user);
	const { leave, most } = ruleOf(rules, kind);
	if (leave !== 'auto' || most === 0 || used(user.id, kind, rules.days) + n > most) return null;
	db.prepare('DELETE FROM approvals WHERE at < ?').run(Date.now() - 366 * DAY);
	const { lastInsertRowid } = db.prepare('INSERT INTO approvals (user_id, kind, n, at) VALUES (?, ?, ?, ?)').run(user.id, kind, n, Date.now());
	return { release: () => void db.prepare('DELETE FROM approvals WHERE id = ?').run(lastInsertRowid) };
}

// ---- Seerr has to agree.

const decides = (r: Rules) => r.movies !== 'seerr' || r.shows !== 'seerr';
/** Two people can share one account. Then the stricter of the two holds. */
const stricter = (a: Rules, b: Rules): Rules => {
	const pick = (x: Leave, y: Leave, xMax: number, yMax: number): [Leave, number] => {
		const order: Leave[] = ['no', 'ask', 'auto', 'seerr'];
		if (x === 'auto' && y === 'auto') return ['auto', Math.min(xMax || Infinity, yMax || Infinity) === Infinity ? 0 : Math.min(xMax || Infinity, yMax || Infinity)];
		return order.indexOf(x) <= order.indexOf(y) ? [x, xMax] : [y, yMax];
	};
	const [movies, movieMax] = pick(a.movies, b.movies, a.movieMax, b.movieMax);
	const [shows, seasonMax] = pick(a.shows, b.shows, a.seasonMax, b.seasonMax);
	return { ...a, movies, movieMax, shows, seasonMax };
};

/** Makes Seerr's own permissions fit the rules, for one account or for all. Returns who was changed and what went wrong. */
export async function agreeWithSeerr(only?: number): Promise<{ changed: number; failed: number }> {
	const done = { changed: 0, failed: 0 };
	if (!seerrReady()) return done;
	const kept = new Map((db.prepare('SELECT account, permissions FROM seerr_before').all() as { account: number; permissions: number }[]).map((r) => [r.account, r.permissions]));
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
			const before = kept.get(id);
			// Whose account it is can't be told right now, so their limits stay.
			if (!rules && !sharesKnown()) continue;
			if (!(rules && decides(rules)) && before === undefined) continue;
			const did = await givePermissions(id, rules && decides(rules) ? rules : null, before, (was) => {
				db.prepare('INSERT OR IGNORE INTO seerr_before (account, permissions) VALUES (?, ?)').run(id, was);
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
