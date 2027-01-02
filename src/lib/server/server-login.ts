import type { Role, SessionUser } from '#lib/types.ts';
import { atomically, audit, db, getSetting, setSetting } from './db.js';
import { oidcReady } from './oidc.js';
import { isOwner } from './owner.js';
import { isRole, isServerOnly } from './roles.js';
import * as jellyfin from './jellyfin-login.js';
import * as plex from './plex-login.js';
import { mediaServer, serverName } from './services/connections.js';
import { linkedTo } from './services/linked.js';

/**
 * Signing in with an account on the media server, Plex or Jellyfin. Such an account opens nothing by itself: it has to
 * be one that may use this very server. The server is asked for that with the site's own connection, so nobody's
 * password or token is kept.
 *
 * Someone's own account here is "plex:" or "jellyfin:" and their number there. An email address or a name never joins
 * two accounts, because each side only knows what someone typed there. Signing in both ways does.
 */

export interface ServerPerson { id: string; name: string; email: string }

// ---- Which ways in are on.

/** The server is fixed when this is switched on, so connecting another one lets nobody else in. */
const server = () => (mediaServer() === 'jellyfin' ? jellyfin : plex);
const name = () => `login_${mediaServer()}`;
const lock = () => getSetting(name());
export const serverOn = () => lock() !== '';
export const oidcOn = () => oidcReady() && getSetting('login_oidc') !== 'off';

const BOTH = "('plex', 'jellyfin')";
export async function switchServer(on: boolean) {
	if (on) setSetting(name(), await server().whose(0));
	else {
		setSetting(name(), '');
		db.prepare(`DELETE FROM sessions WHERE kind IN ${BOTH}`).run();
	}
}
export function switchOidc(on: boolean) {
	setSetting('login_oidc', on ? '' : 'off');
	if (!on) db.prepare("DELETE FROM sessions WHERE kind = 'oidc'").run();
}

/** Another server than the one this was switched on for. Nobody gets in with their account there then. */
export class OtherServer extends Error {}

/** Whether another server is connected now. False when that can't be said. */
export const serverMoved = async () => serverOn() && (await server().whose(15 * 60_000).then((now) => now !== lock(), () => false));

/** Throws unless the server is still the one this was switched on for. Nothing may be sent to it before that. */
export async function sameServer(maxAge: number) {
	if ((await server().whose(maxAge)) !== lock()) throw new OtherServer(`Signing in was switched on for another ${serverName()} server.`);
}

/** Whether this account may come in now. Throws when the server can't say. */
export async function hasAccess(account: string, maxAge: number): Promise<boolean> {
	await sameServer(maxAge);
	return account !== '' && server().mayEnter(account, maxAge);
}

// ---- Signing in.

interface Row { id: string; name: string; email: string; role: Role; plex_role: Role }
const byAccount = (account: string) => db.prepare('SELECT id, name, email, role, plex_role FROM users WHERE plex_id = ?').get(account) as Row | undefined;

const toUser = (u: Row): SessionUser => ({ id: u.id, name: u.name, email: u.email, role: isOwner(u.id) ? 'admin' : u.plex_role, kind: mediaServer(), groups: [] });

/** The account here that belongs to an account on the server. A new one starts as a viewer. */
export function welcome(person: ServerPerson): { user: SessionUser; isNew: boolean } {
	const now = Date.now();
	const known = byAccount(person.id);
	if (!known)
		db.prepare("INSERT INTO users (id, name, email, role, plex_id, plex_role, last_seen, signed_in) VALUES (?, ?, ?, 'viewer', ?, 'viewer', ?, ?)").run(`${mediaServer()}:${person.id}`, person.name, person.email, person.id, now, now);
	else {
		db.prepare('UPDATE users SET last_seen = ?, signed_in = ? WHERE id = ?').run(now, now, known.id);
		// Someone who also uses authentik keeps the name and address from there.
		if (isServerOnly(known.id)) db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(person.name, person.email, known.id);
	}
	return { user: toUser(byAccount(person.id)!), isNew: !known };
}

/** The same person some time later. Null when they lost access to the server, or this way in was switched off. */
export async function stillWelcome(userId: string): Promise<SessionUser | null> {
	const account = accountIdOf(userId);
	if (!serverOn() || !account || !(await hasAccess(account, 5 * 60_000))) return null;
	const user = byAccount(account);
	if (!user) return null;
	db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(Date.now(), user.id);
	return toUser(user);
}

/** What someone is when they come in with the server's account. For people without an authentik account that is what they are. */
export function setServerRole(userId: string, role: Role) {
	if (!isRole(role)) return;
	db.prepare('UPDATE users SET plex_role = ? WHERE id = ?').run(role, userId);
	if (isServerOnly(userId)) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
	db.prepare(`UPDATE sessions SET role = ? WHERE user_id = ? AND kind IN ${BOTH}`).run(role, userId);
}

// ---- One person with two ways in.

/** Someone new with an address that is here already. It may be the same person, so they are asked, once. */
export const maybeAlso = (person: ServerPerson) =>
	person.email !== '' && !byAccount(person.id) && db.prepare("SELECT 1 FROM users WHERE lower(email) = ? AND plex_id = '' AND id NOT LIKE 'plex:%' AND id NOT LIKE 'jellyfin:%'").get(person.email) !== undefined;

/** The account someone signs in with. One on the kind of server that this site had before doesn't count. */
export const accountIdOf = (userId: string) => linkedTo(userId).own;

/**
 * Lets an account on the server open someone's authentik account too. Only call this once they have signed in to both.
 * What they did while they were a separate person comes along.
 */
export function join(userId: string, account: string): 'joined' | 'taken' {
	const other = byAccount(account);
	if (other?.id === userId) return 'joined';
	if (isServerOnly(userId) || accountIdOf(userId) || (other && !isServerOnly(other.id))) return 'taken';
	const me = db.prepare('SELECT name, role FROM users WHERE id = ?').get(userId) as { name: string; role: Role } | undefined;
	if (!me) return 'taken';
	atomically(() => {
		if (other) {
			db.prepare('UPDATE OR IGNORE choices SET user_id = ? WHERE user_id = ?').run(userId, other.id);
			db.prepare('DELETE FROM choices WHERE user_id = ?').run(other.id);
			db.prepare('UPDATE OR IGNORE put_away SET user_id = ? WHERE user_id = ?').run(userId, other.id);
			db.prepare('DELETE FROM put_away WHERE user_id = ?').run(other.id);
			db.prepare('UPDATE OR IGNORE bells SET user_id = ? WHERE user_id = ?').run(userId, other.id);
			db.prepare('DELETE FROM bells WHERE user_id = ?').run(other.id);
			for (const table of ['pushes', 'reports', 'approvals', 'episode_requests', 'tv_requests', 'favorites', 'tests']) db.prepare(`UPDATE ${table} SET user_id = ? WHERE user_id = ?`).run(userId, other.id);
			for (const column of ['only_people', 'seen_by']) db.prepare(`UPDATE tiles SET ${column} = replace(${column}, ?, ?)`).run(JSON.stringify(`id:${other.id}`), JSON.stringify(`id:${userId}`));
			db.prepare('DELETE FROM sessions WHERE user_id = ?').run(other.id);
			// Limits and links an admin gave them stay, unless this account has its own.
			for (const field of ['rules', 'plex_account', 'home_order', 'genre_defaults', 'alerts', 'app_groups'])
				db.prepare(`UPDATE users SET ${field} = (SELECT ${field} FROM users WHERE id = ?) WHERE id = ? AND ${field} = ''`).run(other.id, userId);
			db.prepare('UPDATE users SET seerr_user = (SELECT seerr_user FROM users WHERE id = ?) WHERE id = ? AND seerr_user = 0').run(other.id, userId);
			db.prepare('DELETE FROM users WHERE id = ?').run(other.id);
		}
		// Being an admin never comes along by itself. The owner can choose it in People.
		// What an admin already gave the other account stays.
		const mine = me.role !== 'admin' ? me.role : isRole('family') ? 'family' : 'viewer';
		const role = other && other.plex_role !== 'viewer' ? other.plex_role : mine;
		db.prepare('UPDATE users SET plex_id = ?, plex_role = ? WHERE id = ?').run(account, role, userId);
	});
	audit(me.name, `Connected their ${serverName()} account for signing in`);
	return 'joined';
}

export function part(user: SessionUser) {
	if (isServerOnly(user.id)) return;
	db.prepare("UPDATE users SET plex_id = '', plex_role = 'viewer' WHERE id = ?").run(user.id);
	db.prepare(`DELETE FROM sessions WHERE user_id = ? AND kind IN ${BOTH}`).run(user.id);
	audit(user.name, `Disconnected their ${serverName()} account from signing in`);
}
