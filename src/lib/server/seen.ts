import type { Role, SessionUser } from '#lib/types.ts';
import { isServerOnly } from './roles.js';

/**
 * Who sees an app: a list, and anyone who fits one thing in it sees the app. Nobody else does, also no other admin.
 * - `everyone`, also with a role that is added later
 * - `role:` and the id of a role
 * - `group:` and a group of the sign-in provider
 * - `family-group:` and a group, for family in it. Only from before 1.0.56, when an app could ask for both
 * - `id:` and a person who has signed in, or `email:` and someone who still has to
 */
export const SEEN = /^(everyone$|role:[a-z][a-z0-9]*$|(family-)?group:|(id|email):.)/;
export const EVERYONE = 'everyone';

export function sees(user: SessionUser, seen: string[]): boolean {
	return seen.includes(EVERYONE) || seen.includes(`role:${user.role}`) || seen.includes(`id:${user.id}`)
		|| (user.email !== '' && !isServerOnly(user.id) && seen.includes(`email:${user.email.toLowerCase()}`))
		|| user.groups.some((g) => seen.includes(`group:${g}`) || (user.role === 'family' && seen.includes(`family-group:${g}`)));
}

// ---- How it was written until 1.0.55: chosen people alone, or else a role and every higher one, with or without groups. Those columns are
// still filled in, so an older version that is put back never shows an app to more people.

export interface Before { min_role: Role; only_groups: string; only_people: string }

function fromBefore(b: Before): string[] {
	const [groups, people] = [JSON.parse(b.only_groups), JSON.parse(b.only_people)] as string[][];
	if (people.length) return people;
	if (b.min_role === 'admin') return ['role:admin'];
	if (groups.length) return ['role:admin', ...groups.map((g) => `${b.min_role === 'family' ? 'family-' : ''}group:${g}`)];
	return b.min_role === 'family' ? ['role:family', 'role:admin'] : [EVERYONE];
}

/** The same people where that could be said, and otherwise fewer. */
export function toBefore(seen: string[]): Before {
	const those = (kind: string) => seen.filter((s) => s.startsWith(`${kind}:`));
	const cut = (list: string[]) => list.map((s) => s.slice(s.indexOf(':') + 1));
	const [roles, groups, family, people] = [cut(those('role')), cut(those('group')), cut(those('family-group')), seen.filter((s) => /^(id|email):/.test(s))];
	const as = (min_role: Role, only: string[] = [], who: string[] = []): Before => ({ min_role, only_groups: JSON.stringify(only), only_people: JSON.stringify(who) });
	if (seen.includes(EVERYONE)) return as('viewer');
	// Without admins in the list, the older version has to have people, because it shows everything else to admins.
	if (!roles.includes('admin')) return as('admin', [], people.length ? people : ['id:-']);
	if (roles.length === 1 && !people.length && groups.length && !family.length) return as('viewer', groups);
	if (roles.length === 1 && !people.length && family.length && !groups.length) return as('family', family);
	return as(roles.includes('family') ? 'family' : 'admin');
}

/** The list, unless an older version or an older backup has changed the columns since. Then those count. */
export function readSeen(row: Before & { seen_by: string }): string[] {
	const seen: string[] = row.seen_by ? JSON.parse(row.seen_by) : [];
	const same = toBefore(seen);
	const kept = row.seen_by !== '' && same.min_role === row.min_role && same.only_groups === row.only_groups && same.only_people === row.only_people;
	return kept ? seen : fromBefore(row);
}
