import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import type { Role, SessionUser } from '../src/lib/types.ts';

let seen: typeof import('../src/lib/server/seen.ts');
beforeAll(async () => {
	process.env.CONFIG_DIR = mkdtempSync(join(tmpdir(), 'home-'));
	seen = await import('../src/lib/server/seen.ts');
});

type Row = Parameters<typeof seen.readSeen>[0];
const ROLES: Role[] = ['viewer', 'family', 'admin'];
/** Every role, with each mix of two groups, as three people: one picked by name, one by address, one not at all. */
const everybody: SessionUser[] = ROLES.flatMap((role) => [[], ['a'], ['b'], ['a', 'b']].flatMap((groups) => ['one', 'two', 'plex:3'].map((id) => ({ id, name: id, email: `${id === 'one' ? 'one' : 'two'}@example.com`, role, kind: 'oidc' as const, groups }))));
const at = (role: Role) => ROLES.indexOf(role);
/** The rule as it was in 1.0.55. */
function before(u: SessionUser, r: Omit<Row, 'seen_by'>): boolean {
	const [groups, people] = [JSON.parse(r.only_groups), JSON.parse(r.only_people)] as string[][];
	if (people.length) return people.includes(`id:${u.id}`) || (!u.id.startsWith('plex:') && people.includes(`email:${u.email}`));
	return at(u.role) >= at(r.min_role) && (u.role === 'admin' || !groups.length || groups.some((g) => u.groups.includes(g)));
}
const PEOPLE = [[], ['id:one'], ['email:two@example.com'], ['id:one', 'email:two@example.com']];

it('keeps exactly the same people for every app that was saved before', () => {
	for (const min_role of ROLES)
		for (const only of [[], ['a'], ['b'], ['a', 'b']])
			for (const people of PEOPLE) {
				const row = { min_role, only_groups: JSON.stringify(only), only_people: JSON.stringify(people), seen_by: '' };
				const list = seen.readSeen(row);
				expect(list.every((s) => seen.SEEN.test(s))).toBe(true);
				for (const u of everybody) expect(seen.sees(u, list), JSON.stringify([row, u])).toBe(before(u, row));
				// Saved again without a change, nothing changes.
				expect(seen.readSeen({ ...seen.toBefore(list), seen_by: JSON.stringify(list) })).toEqual(list);
			}
});

it('never shows an app to more people in an older version', () => {
	const parts = ['role:viewer', 'role:family', 'role:admin', 'group:a', 'group:b', 'family-group:a', 'id:one', 'email:two@example.com'];
	for (let n = 0; n < 2 ** parts.length; n++) {
		const list = parts.filter((_, i) => n & (1 << i));
		const old = seen.toBefore(list);
		for (const u of everybody) if (before(u, old)) expect(seen.sees(u, list), JSON.stringify([list, old, u])).toBe(true);
		expect(seen.readSeen({ ...old, seen_by: JSON.stringify(list) })).toEqual(list);
	}
});

it('goes by what an older version saved after that', () => {
	const list = ['role:family', 'id:one'];
	const row = { ...seen.toBefore(list), only_people: '["id:two"]', seen_by: JSON.stringify(list) };
	expect(seen.readSeen(row)).toEqual(['id:two']);
});
