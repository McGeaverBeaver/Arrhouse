import type { Cookies } from '@sveltejs/kit';
import { mayManage } from '#lib/rights.ts';
import type { Role, SessionUser } from '#lib/types.ts';
import { decrypt, encrypt, hash, token } from './crypto.js';
import { audit, db } from './db.js';
import { lastWay, rememberWay } from './device.js';
import { finishSetup, localOn, settingUp } from './first.js';
import { recheck, type Person } from './oidc.js';
import { accessOf, isOwner, meetOwner } from './owner.js';
import { setServerRole, stillWelcome, welcome, type ServerPerson } from './server-login.js';
import { isServerOnly, roleFor } from './roles.js';
import { serverName } from './services/connections.js';

const DAY = 86_400_000;
export const LIFETIME = 30 * DAY;
export const RECHECK_EVERY = 15 * 60_000;
/** After authentik didn't answer, how long pages go on without asking it again. */
const PAUSE = 60_000;
/** How long people stay signed in while authentik itself is down. */
export const OUTAGE_GRACE = 60 * 60_000;
const LOCAL_LIFETIME = 12 * 3_600_000;

interface Row {
	id: string;
	user_id: string;
	kind: SessionUser['kind'];
	name: string;
	email: string;
	role: Role;
	groups: string;
	refresh_token: string | null;
	checked_at: number;
	expires_at: number;
}

const cookieName = (secure: boolean) => (secure ? '__Host-session' : 'session');
const cookieOptions = (secure: boolean) => ({ path: '/', httpOnly: true, secure, sameSite: 'lax' as const });

/** The owner stays an admin whatever their groups say, so changing those can't lock them out. */
export const roleOf = (person: Person): Role | null => (isServerOnly(person.id) ? null : isOwner(person.id) ? 'admin' : roleFor(person.groups));

export function rememberUser(person: Person, role: Role, signedIn = false) {
	db.prepare(
		`INSERT INTO users (id, name, email, role, last_seen) VALUES (?, ?, ?, ?, ?)
		 ON CONFLICT (id) DO UPDATE SET name = excluded.name, email = excluded.email, role = excluded.role, last_seen = excluded.last_seen`
	).run(person.id, person.name, person.email, role, Date.now());
	if (signedIn) db.prepare('UPDATE users SET signed_in = ? WHERE id = ?').run(Date.now(), person.id);
	meetOwner(person, role);
}

export function createSession(
	cookies: Cookies,
	secure: boolean,
	user: SessionUser,
	refreshToken: string | null
) {
	db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
	endSession(cookies, secure);
	if (settingUp() && user.kind !== 'local' && user.role === 'admin') {
		finishSetup(user);
		if (!localOn()) endLocalSessions();
	}
	refused.delete(user.id);
	const value = token();
	const life = user.kind === 'local' ? LOCAL_LIFETIME : LIFETIME;
	db.prepare(
		`INSERT INTO sessions (id, user_id, kind, name, email, role, groups, refresh_token, checked_at, expires_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(hash(value), user.id, user.kind, user.name, user.email, user.role, JSON.stringify(user.groups), refreshToken && encrypt(refreshToken), Date.now(), Date.now() + life);
	cookies.set(cookieName(secure), value, { ...cookieOptions(secure), maxAge: life / 1000 });
	if (user.kind !== 'local') rememberWay(cookies, secure, user.kind, 'in');
}

/** Lets someone in who has access to the media server. Whoever sets up the site becomes its admin. */
export function enterWithServer(cookies: Cookies, secure: boolean, person: ServerPerson, first = false) {
	let { user, isNew } = welcome(person);
	if (first) {
		setServerRole(user.id, 'admin');
		user = { ...user, role: 'admin' };
	}
	if (isNew) audit(user.name, `Signed in with ${serverName()} for the first time`);
	createSession(cookies, secure, user, null);
}

/** Signing out also ends the notifications on that device. */
export function signOut(cookies: Cookies, secure: boolean) {
	const value = cookies.get(cookieName(secure));
	if (value) db.prepare('DELETE FROM pushes WHERE session = ?').run(hash(value));
	endSession(cookies, secure);
	rememberWay(cookies, secure, lastWay(cookies).way, 'out');
}

/** The sign-in this browser has, to tie its notifications to. */
export const sessionOf = (cookies: Cookies, secure: boolean) => hash(cookies.get(cookieName(secure)) ?? '');

export function endSession(cookies: Cookies, secure: boolean) {
	const value = cookies.get(cookieName(secure));
	if (!value) return;
	db.prepare('DELETE FROM sessions WHERE id = ?').run(hash(value));
	cookies.delete(cookieName(secure), cookieOptions(secure));
}

const find = (id: string) => db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as Row | undefined;
const drop = (id: string) => void db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
/** Whoever isn't welcome anymore, until they get in again. Signing out is something else. */
const refused = new Set<string>();
function turnAway(row: Row) {
	refused.add(row.user_id);
	drop(row.id);
}
const toUser = (row: Row): SessionUser => ({ id: row.user_id, name: row.name, email: row.email, role: row.role, kind: row.kind, groups: JSON.parse(row.groups) });

// Refresh tokens can only be used once, so simultaneous requests share one check.
const checks = new Map<string, Promise<SessionUser | null>>();
let silent = -Infinity;
const inGrace = (row: Row) => Date.now() - row.checked_at < RECHECK_EVERY + OUTAGE_GRACE;

async function checkServer(row: Row): Promise<SessionUser | null> {
	try {
		const user = await stillWelcome(row.user_id);
		if (user) db.prepare('UPDATE sessions SET name = ?, email = ?, role = ?, checked_at = ? WHERE id = ?').run(user.name, user.email, user.role, Date.now(), row.id);
		else turnAway(row);
		return user;
	} catch (error) {
		console.error(`Could not recheck a session with ${serverName()}:`, error instanceof Error ? error.message : error);
		return inGrace(row) ? toUser(row) : null;
	}
}

async function check(row: Row): Promise<SessionUser | null> {
	if (row.kind === 'plex' || row.kind === 'jellyfin') return checkServer(row);
	if (!row.refresh_token) {
		// authentik gave no refresh token, so the only way to check again is a new sign-in.
		drop(row.id);
		return null;
	}
	// It didn't answer a moment ago, so not every page has to wait for it.
	if (Date.now() - silent < PAUSE && inGrace(row)) return toUser(row);
	try {
		const fresh = await recheck(decrypt(row.refresh_token), row.user_id, (next) => {
			db.prepare('UPDATE sessions SET refresh_token = ? WHERE id = ?').run(encrypt(next), row.id);
		});
		silent = -Infinity;
		const role = fresh && roleOf(fresh);
		if (!fresh || !role) {
			turnAway(row);
			return null;
		}
		db.prepare('UPDATE sessions SET name = ?, email = ?, role = ?, groups = ?, checked_at = ? WHERE id = ?').run(
			fresh.name, fresh.email, role, JSON.stringify(fresh.groups), Date.now(), row.id
		);
		rememberUser(fresh, role);
		return { id: row.user_id, name: fresh.name, email: fresh.email, role, kind: 'oidc', groups: fresh.groups };
	} catch (error) {
		console.error('Could not recheck a session with authentik:', error instanceof Error ? error.message : error);
		silent = Date.now();
		return inGrace(row) ? toUser(row) : null;
	}
}

/** Who this sign-in belongs to now. Asks again when that was last done a while ago. */
async function current(row: Row): Promise<SessionUser | null> {
	if (row.expires_at < Date.now() || (row.kind === 'local' && !localOn())) return null;
	if (row.kind === 'local' || Date.now() - row.checked_at < RECHECK_EVERY) return toUser(row);
	let running = checks.get(row.id);
	if (!running) {
		running = check(row).finally(() => checks.delete(row.id));
		checks.set(row.id, running);
	}
	return running;
}
/** The same for a sign-in that isn't being used right now, before something is sent to its device. */
export const stillSignedIn = async (id: string): Promise<SessionUser | null> => {
	const row = find(id);
	return row ? current(row) : null;
};

/** Whether someone may manage this kind of title right now, for a task that goes on without them. They may have signed out since. */
export async function stillMay(id: string, kind: 'movie' | 'tv'): Promise<boolean> {
	const row = db.prepare('SELECT * FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY checked_at DESC LIMIT 1').get(id, Date.now()) as Row | undefined;
	if (row) {
		// Without a refresh token there is nothing to ask authentik with. What it said last counts, as it does after signing out, and the sign-in itself ends at the next visit.
		const user = row.kind === 'oidc' && !row.refresh_token ? toUser(row) : await current(row);
		return user !== null && mayManage(accessOf(user).rights, kind);
	}
	if (id === 'local') return localOn();
	const known = refused.has(id) ? undefined : (db.prepare('SELECT name, email, role FROM users WHERE id = ?').get(id) as Pick<Row, 'name' | 'email' | 'role'> | undefined);
	return known !== undefined && mayManage(accessOf({ ...known, id, kind: 'oidc', groups: [] }).rights, kind);
}

export async function readSession(cookies: Cookies, secure: boolean): Promise<SessionUser | null> {
	const value = cookies.get(cookieName(secure));
	if (!value) return null;
	const row = find(hash(value));
	const now = Date.now();
	if (!row || row.expires_at < now || (row.kind === 'local' && !localOn())) {
		endSession(cookies, secure);
		return null;
	}
	if (row.kind === 'local' || now - row.checked_at >= RECHECK_EVERY) return current(row);
	if (row.expires_at - now < LIFETIME - DAY) {
		db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(now + LIFETIME, row.id);
		cookies.set(cookieName(secure), value, { ...cookieOptions(secure), maxAge: LIFETIME / 1000 });
		rememberWay(cookies, secure, row.kind, 'in');
	}
	return toUser(row);
}

/** Turning the switch off ends every local session, including after a restart. */
export function endLocalSessions() {
	db.prepare("DELETE FROM sessions WHERE kind = 'local'").run();
}

/** Everyone who has ever signed in. */
export const peopleSeen = () => db.prepare('SELECT id, name, email FROM users ORDER BY name COLLATE NOCASE').all() as { id: string; name: string; email: string }[];

/** Groups of the people who are signed in, so an admin can pick from them. */
export const groupsSeen = (): string[] =>
	(db.prepare('SELECT DISTINCT value FROM sessions, json_each(sessions.groups) ORDER BY value').all() as { value: string }[]).map((g) => g.value);
