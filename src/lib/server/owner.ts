import { SITE_PARTS, type SitePart, type Role, type SessionUser } from '#lib/types.ts';
import { audit, db, getSetting, setSetting } from './db.js';
import { OWNER } from './env.js';

/**
 * One person can own the site: the admin whose email address is in OWNER. They alone manage its settings, and
 * decide who else may manage which part. Until that person is known, every admin manages everything, so a typing
 * mistake locks nobody out.
 *
 * The first admin who signs in with the address is remembered by their account. From then on another account
 * with the same address is not the owner.
 */
const ownerId = () => (OWNER ? getSetting('owner_id') : '');
export const isOwner = (userId: string) => userId !== '' && userId === ownerId();

function claim(id: string, name: string) {
	setSetting('owner_id', id);
	audit('Arrhouse', `${name} is the owner now`);
}

/** Once at the start. Another address, or none, forgets who it was. */
export function settleOwner() {
	if (getSetting('owner_named') !== OWNER) {
		setSetting('owner_named', OWNER);
		setSetting('owner_id', '');
	}
	if (!OWNER || ownerId()) return;
	const found = db.prepare("SELECT id, name FROM users WHERE role = 'admin' AND lower(email) = ? AND id NOT LIKE 'plex:%' AND id NOT LIKE 'jellyfin:%'").all(OWNER) as { id: string; name: string }[];
	if (found.length === 1) claim(found[0].id, found[0].name);
	else console.log(found.length ? 'OWNER fits more than one admin, so every admin can still manage the site.' : 'No admin with the address in OWNER has signed in yet, so every admin can still manage the site.');
}

/** After a backup was restored. */
export function setOwner(id: string) {
	setSetting('owner_named', OWNER);
	setSetting('owner_id', OWNER ? id : '');
}

export function meetOwner(person: { id: string; name: string; email: string }, role: Role) {
	if (OWNER && !ownerId() && role === 'admin' && person.email.toLowerCase() === OWNER) claim(person.id, person.name);
}

/**
 * The Library isn't about the site's settings, so it isn't one of their parts. Admins have it unless the owner took it
 * away, and others only when the owner gave it to them. Kept with the parts.
 */
const LIBRARY = 'library';
const NO_LIBRARY = '-library';
export function hasLibrary(role: Role, parts: string): boolean {
	const said = JSON.parse(parts || '[]') as string[];
	return role === 'admin' ? !ownerId() || !said.includes(NO_LIBRARY) : ownerId() !== '' && said.includes(LIBRARY);
}

const partsOf = (json: string) => SITE_PARTS.filter((p) => (JSON.parse(json || '[]') as string[]).includes(p));

/** What someone may manage, and whether they have the last word. Someone with the container's log always has. */
export function accessOf(user: SessionUser | null): { owner: boolean; manages: readonly SitePart[]; library: boolean } {
	if (!user) return { owner: false, manages: [], library: false };
	if (user.kind === 'local' || isOwner(user.id) || (!ownerId() && user.role === 'admin')) return { owner: true, manages: SITE_PARTS, library: true };
	if (!ownerId()) return { owner: false, manages: [], library: false };
	const row = db.prepare('SELECT parts FROM users WHERE id = ?').get(user.id) as { parts: string } | undefined;
	return { owner: false, manages: partsOf(row?.parts ?? ''), library: hasLibrary(user.role, row?.parts ?? '') };
}

export const givenTo = (parts: string) => (ownerId() ? partsOf(parts) : []);
export function giveParts(id: string, role: Role, parts: readonly SitePart[], library: boolean) {
	const all = [...parts, ...(library === (role === 'admin') ? [] : [library ? LIBRARY : NO_LIBRARY])];
	db.prepare('UPDATE users SET parts = ? WHERE id = ?').run(all.length ? JSON.stringify(all) : '', id);
}

/** For the people who can do something about it: who the owner is, or why there is none. */
export const ownerStatus = () => ({ named: OWNER, known: ownerId() !== '' });

/** Roles and the limits for everyone also change what the person at the wheel gets, so they are for admins. */
export const mayRoles = (who: { owner: boolean; user: SessionUser | null }) => who.owner || who.user?.role === 'admin';
