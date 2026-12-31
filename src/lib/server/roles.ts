import { RIGHTS, type Right, type Role } from '#lib/types.ts';
import { atomically, db, getSetting, setSetting } from './db.js';
import { oidcSettings, saveOidcSettings } from './settings.js';

export const split = (list: string) => list.split(',').map((g) => g.trim()).filter(Boolean);

/**
 * What people can be. Everyone has one role. Admin can do everything, and new people start as a viewer, so those two
 * always stay. Other roles decide which apps someone sees, and may let them do more. An id never changes and is never used again.
 */
export interface RoleInfo {
	id: Role;
	name: string;
	/** The groups of the sign-in provider that give this role, with commas between. */
	groups: string;
	/** What it lets people do. Nothing, until an admin says so. */
	rights?: Right[];
	/** It was removed, and its groups give this role now. */
	to?: Role;
}
const START: Omit<RoleInfo, 'groups'>[] = [{ id: 'viewer', name: 'Viewer' }, { id: 'family', name: 'Family' }, { id: 'admin', name: 'Admin' }];
const OLD_GROUPS = { viewer: 'viewerGroups', family: 'familyGroups', admin: 'adminGroups' } as const;
export const ROLE_ID = /^(viewer|family|admin|r[a-z0-9]{1,20})$/;
export const MAX_NAME = 30;
const MOST = 30;

/** Every role, admin last, with the removed ones whose groups still count. */
function all(): RoleInfo[] {
	const saved = JSON.parse(getSetting('roles') || 'null') as RoleInfo[] | null;
	const list = saved ? [...saved] : START;
	const settings = oidcSettings();
	const [viewer, admin] = ['viewer', 'admin'].map((id) => list.find((r) => r.id === id) ?? START.find((r) => r.id === id)!);
	return [viewer, ...list.filter((r) => r.id !== 'viewer' && r.id !== 'admin'), admin].map((r) => ({ ...r, groups: r.id in OLD_GROUPS ? settings[OLD_GROUPS[r.id as keyof typeof OLD_GROUPS]] : ((r as RoleInfo).groups ?? '') }));
}
export const roles = () => all().filter((r) => !r.to);
/** The ones that groups can give. */
export const groupRoles = all;
export const isRole = (id: string) => roles().some((r) => r.id === id);
/** What a role lets people do. Never anything for viewers, because that is what everybody starts as. Admins aren't limited by this. */
export const rightsIn = (id: Role): Right[] => {
	const said = (id === 'viewer' && []) || roles().find((r) => r.id === id)?.rights || [];
	return id === 'admin' ? [...RIGHTS] : RIGHTS.filter((r) => said.includes(r));
};
export const roleName = (id: Role) => roles().find((r) => r.id === id)?.name ?? 'No role';

function save(list: RoleInfo[]) {
	const settings = oidcSettings();
	for (const [id, field] of Object.entries(OLD_GROUPS)) settings[field] = list.find((r) => r.id === id)?.groups ?? '';
	saveOidcSettings(settings);
	// A removed role without groups has nothing left to say.
	setSetting('roles', JSON.stringify(list.filter((r) => !r.to || split(r.groups).length).map(({ id, name, groups, rights, to }) => ({ id, name, ...(id in OLD_GROUPS ? {} : { groups }), ...(rights?.length && !to ? { rights } : {}), ...(to ? { to } : {}) }))));
}

/** The role that someone's groups give them, or null for no access. With more than one, the last in the list counts. */
export function roleFor(groups: string[], list: Pick<RoleInfo, 'id' | 'groups' | 'to'>[] = all()): Role | null {
	const found = list.findLast((r) => split(r.groups).some((g) => groups.includes(g)));
	return found ? (found.to ?? found.id) : null;
}
/** The list with other groups. What isn't named keeps its own. */
export const withGroups = (next: Record<string, string>) => all().map((r) => ({ ...r, groups: next[r.id] ?? r.groups }));
export const saveGroups = save;

// ---- For admins. Each gives back what is wrong, or nothing.

function wrongName(name: string, but = ''): string {
	if (!name) return 'Enter a name.';
	return roles().some((r) => r.id !== but && r.name.toLowerCase() === name.toLowerCase()) ? `There already is a role called ${name}.` : '';
}
export function addRole(name: string, rights: Right[] = []): string {
	const wrong = wrongName(name) || (roles().length >= MOST ? 'That’s the most roles there can be.' : '');
	if (wrong) return wrong;
	const list = all();
	save([...list.slice(0, -1), { id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, groups: '', rights }, list.at(-1)!]);
	return '';
}
export function renameRole(id: Role, name: string): string {
	const wrong = wrongName(name, id);
	if (!wrong) save(all().map((r) => (r.id === id ? { ...r, name } : r)));
	return wrong;
}
export const mayHaveRights = (id: Role) => id !== 'viewer' && id !== 'admin';
export const setRights = (id: Role, rights: Right[]) => save(all().map((r) => (r.id === id && mayHaveRights(id) ? { ...r, rights } : r)));
/** The roles its people can get when it's removed: never one that lets them do more. */
export const mayBecome = (id: Role) => {
	const had = rightsIn(id);
	return roles().filter((r) => r.id !== id && r.id !== 'admin' && rightsIn(r.id).every((x) => had.includes(x)));
};
export const mayRemove = (id: Role) => id !== 'viewer' && id !== 'admin';

/** How many people have it, however they sign in. */
export const countOf = (id: Role) => (db.prepare('SELECT COUNT(*) AS n FROM users WHERE role = ? OR (plex_id != \'\' AND plex_role = ?)').get(id, id) as { n: number }).n;

/**
 * Its people get another role. That one never gains anything from it: apps that were shared with the removed role
 * aren't shared with the other one. Its groups keep their place in the list, so nobody else's role changes.
 */
export function removeRole(id: Role, to: Role, forgetIn: (id: Role) => void): string {
	if (!isRole(id) || !mayRemove(id)) return 'This role can’t be removed.';
	if (!mayBecome(id).some((r) => r.id === to)) return 'Pick another role for its people.';
	atomically(() => {
		for (const [table, column] of [['users', 'role'], ['users', 'plex_role'], ['sessions', 'role']]) db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${column} = ?`).run(to, id);
		forgetIn(id);
		// Without a provider, the usual groups of Family were never chosen by anyone.
		const used = getSetting('oidc_issuer') !== '';
		save(all().map((r) => (r.id === id ? { ...r, groups: used ? r.groups : '', to } : r.to === id ? { ...r, to } : r)));
	});
	return '';
}

/** People who only ever signed in with an account on the media server. Their email address is what Plex says it is, and Jellyfin has none, so nothing goes by it. */
export const isServerOnly = (userId: string) => /^(plex|jellyfin):/.test(userId);

/** Only paths inside this site, so a crafted link can't send people elsewhere after sign-in. */
export function safePath(path: string | null | undefined): string {
	if (!path || !path.startsWith('/') || /[\\\u0000-\u001f]/.test(path)) return '/';
	const url = new URL(path, 'http://internal.invalid');
	if (url.origin !== 'http://internal.invalid' || url.pathname.startsWith('//') || url.pathname.startsWith('/auth/')) return '/';
	return url.pathname + url.search;
}
