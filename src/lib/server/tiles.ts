import type { AppGroup, MyTile, SessionUser, Tile } from '#lib/types.ts';
import { atomically, db } from './db.js';
import { iconWidth } from './icons.js';
import { rulesFor } from './rules.js';
import { readSeen, sees, toBefore, type Before } from './seen.js';

interface Row extends Before { id: number; name: string; description: string; url: string; grp: string; seen_by: string; hidden: number; native: Tile['native']; seems: Tile['seems']; icon_from: string; uploaded: number | null; icon_at: number | null; head: Uint8Array | null }

export const allTiles = (): Tile[] =>
	(db.prepare(
		`SELECT tiles.*, icons.uploaded, icons.at AS icon_at, substr(icons.bytes, 1, 400) AS head
		 FROM tiles LEFT JOIN icons ON icons.tile_id = tiles.id ORDER BY position, tiles.id`
	).all() as unknown as Row[]).map((r) => ({
		id: r.id, name: r.name, description: r.description, url: r.url, group: r.grp, seenBy: readSeen(r), hidden: r.hidden === 1, native: r.native, seems: r.seems,
		icon: r.head ? `/img/app/${r.id}?v=${r.icon_at}${iconWidth(r.head) < 48 ? '&small' : ''}` : '', iconFrom: r.icon_from, iconSet: r.uploaded === 1
	}));

const mayOpen = (user: SessionUser, t: Tile) => !t.hidden && sees(user, t.seenBy);

const phoneApp = (t: Tile) => (t.native === 'web' ? '' : t.native || t.seems);

/** The apps this person may open, in their own order. One that came since goes last, and without an order of their own they are as an admin put them. */
function openTo(user: SessionUser): Tile[] {
	if (!rulesFor(user).apps) return [];
	const open = new Map(allTiles().filter((t) => mayOpen(user, t)).map((t) => [t.id, t]));
	return [...new Set([...ownOrder(user), ...defaultOrder()])].flatMap((id) => open.get(id) ?? []);
}
const ownOrder = (user: SessionUser): number[] => JSON.parse((db.prepare('SELECT app_order FROM users WHERE id = ?').get(user.id) as { app_order: string } | undefined)?.app_order || '[]');
export const hasOwnOrder = (user: SessionUser) => ownOrder(user).length > 0;

/** The order an admin gave the apps, which is what everybody starts with. */
export const defaultOrder = () => (db.prepare('SELECT id FROM tiles ORDER BY menu_position, id').all() as { id: number }[]).map((t) => t.id);

/** The apps this person may open, in the order of the menu. The ones that are off are in neither the menu nor the Apps page. */
export function tilesFor(user: SessionUser): MyTile[] {
	const away = new Set((db.prepare('SELECT tile_id FROM put_away WHERE user_id = ?').all(user.id) as { tile_id: number }[]).map((r) => r.tile_id));
	return openTo(user).map((t) => ({ id: t.id, name: t.name, description: t.description, url: t.url, group: t.group, icon: t.icon, native: phoneApp(t), away: away.has(t.id) }));
}

/** The apps for the menu. How many of them show depends on the screen. */
export const menuFor = (user: SessionUser) => tilesFor(user).filter((t) => !t.away).map(({ id, name, url, icon, native }) => ({ id, name, url, icon, native }));

/** Turns apps on and off, for the menu and the Apps page at once. */
function putAway(user: SessionUser, mine: number[], away: number[]) {
	for (const id of mine) db.prepare(away.includes(id) ? 'INSERT OR IGNORE INTO put_away (user_id, tile_id) VALUES (?, ?)' : 'DELETE FROM put_away WHERE user_id = ? AND tile_id = ?').run(user.id, id);
}

export function arrangeMine(user: SessionUser, order: number[], away: number[]) {
	const mine = openTo(user).map((t) => t.id);
	const next = [...new Set([...order.filter((id) => mine.includes(id)), ...mine])];
	atomically(() => {
		// Turning one off is no reason to stop following the order an admin sets.
		if (next.join() !== mine.join()) {
			// An app they can't open right now keeps its place at the end, in case it comes back.
			const kept = ownOrder(user).filter((id) => !mine.includes(id));
			db.prepare('UPDATE users SET app_order = ? WHERE id = ?').run(JSON.stringify([...next, ...kept]), user.id);
		}
		putAway(user, mine, away);
	});
}
/** Back to the order everybody starts with. What is off stays off. */
export const forgetOrder = (user: SessionUser) => void db.prepare("UPDATE users SET app_order = '' WHERE id = ?").run(user.id);

// ---- The Apps page. Its groups and order are its own. Only what is off is the same as in the menu.

type Saved = { name: string; ids: number[] }[];

/** Groups with the same name become one, and an app stands in the first group that has it. */
function tidy(groups: Saved): Saved {
	const out = new Map<string, number[]>();
	const seen = new Set<number>();
	for (const g of groups) {
		const ids = out.get(g.name) ?? [];
		for (const id of g.ids) if (!seen.has(id)) ids.push(id), seen.add(id);
		if (ids.length) out.set(g.name, ids);
	}
	return [...out].map(([name, ids]) => ({ name, ids }));
}

/** Puts apps under someone's groups. One that isn't in them yet joins the group an admin gave it, or that group comes last. */
function under<T extends { id: number; group: string }>(tiles: T[], groups: Saved): AppGroup<T>[] {
	const known = new Set(groups.flatMap((g) => g.ids));
	const all = tidy([...groups, ...tiles.filter((t) => !known.has(t.id)).map((t) => ({ name: t.group, ids: [t.id] }))]);
	return all.map((g) => ({ name: g.name, tiles: g.ids.flatMap((id) => tiles.find((t) => t.id === id) ?? []) })).filter((g) => g.tiles.length);
}

const ownGroups = (user: SessionUser): Saved => JSON.parse((db.prepare('SELECT app_groups FROM users WHERE id = ?').get(user.id) as { app_groups: string } | undefined)?.app_groups || '[]');

/** This person's Apps page, with the apps they took off it, and whether they arranged it themselves. */
export function appPage(user: SessionUser): { groups: AppGroup<MyTile>[]; own: boolean } {
	const own = ownGroups(user);
	// Apps that aren't in those groups come in the order of the shared page, not of the menu.
	const mine = new Map(tilesFor(user).map((t) => [t.id, t]));
	return { groups: under(allTiles().flatMap((t) => mine.get(t.id) ?? []), own), own: own.length > 0 };
}

/** What someone sent from the page where apps are arranged. Null when it isn't that. */
export function readGroups(sent: string): Saved | null {
	let groups: unknown;
	try {
		groups = JSON.parse(sent);
	} catch {
		return null;
	}
	if (!Array.isArray(groups) || groups.length > 200) return null;
	const ok = groups.every((g) => g && typeof g.name === 'string' && Array.isArray(g.ids) && g.ids.every(Number.isSafeInteger));
	return ok ? tidy((groups as Saved).map((g) => ({ name: g.name.trim().slice(0, 40), ids: g.ids }))) : null;
}

export function arrangeApps(user: SessionUser, groups: Saved, away: number[]) {
	const mine = tilesFor(user).map((t) => t.id);
	// An app they can't open right now keeps its place, in case it comes back.
	const kept = ownGroups(user).map((g) => ({ name: g.name, ids: g.ids.filter((id) => !mine.includes(id)) }));
	const next = tidy([...groups.map((g) => ({ name: g.name, ids: g.ids.filter((id) => mine.includes(id)) })), ...kept]);
	atomically(() => {
		db.prepare('UPDATE users SET app_groups = ? WHERE id = ?').run(JSON.stringify(next), user.id);
		putAway(user, mine, away);
	});
}
/** Back to the groups and order everybody starts with. What they took off the page stays off. */
export const forgetGroups = (user: SessionUser) => void db.prepare("UPDATE users SET app_groups = '' WHERE id = ?").run(user.id);

/** The groups and order everybody starts with, with every app there is. */
export const sharedPage = () => under(allTiles(), []);
export function arrangeForAll(groups: Saved) {
	const place = db.prepare('UPDATE tiles SET grp = ?, position = ? WHERE id = ?');
	atomically(() => {
		let at = 0;
		for (const g of under(allTiles(), groups)) for (const t of g.tiles) place.run(g.name, ++at, t.id);
	});
}

/** Adds the tile when its id is 0, otherwise changes it. Returns its id. */
export function saveTile(t: Omit<Tile, 'icon' | 'iconSet' | 'seems'>): number {
	const old = toBefore(t.seenBy);
	const who = [old.min_role, old.only_groups, old.only_people, JSON.stringify(t.seenBy)];
	if (t.id) {
		db.prepare(`UPDATE tiles SET name = ?, description = ?, url = ?, grp = ?, min_role = ?, only_groups = ?, only_people = ?, seen_by = ?, hidden = ?, native = ?, icon_from = ?, seems = CASE WHEN url = ? THEN seems ELSE '' END WHERE id = ?`).run(
			t.name, t.description, t.url, t.group, ...who, Number(t.hidden), t.native, t.iconFrom, t.url, t.id
		);
		return t.id;
	}
	return Number(
		db.prepare(
			`INSERT INTO tiles (name, description, url, grp, min_role, only_groups, only_people, seen_by, hidden, native, icon_from, position, menu_position)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM tiles), (SELECT COALESCE(MAX(menu_position), 0) + 1 FROM tiles))`
		).run(t.name, t.description, t.url, t.group, ...who, Number(t.hidden), t.native, t.iconFrom).lastInsertRowid
	);
}

/** A role that is removed takes itself off every app. An app that nobody else saw is seen by nobody then. */
export function forgetRole(id: string) {
	for (const t of allTiles()) {
		const left = t.seenBy.filter((s) => s !== `role:${id}` && !(id === 'family' && s.startsWith('family-group:')));
		if (left.length === t.seenBy.length) continue;
		const old = toBefore(left);
		db.prepare('UPDATE tiles SET min_role = ?, only_groups = ?, only_people = ?, seen_by = ? WHERE id = ?').run(old.min_role, old.only_groups, old.only_people, JSON.stringify(left), t.id);
	}
}

export const setSeems = (t: Pick<Tile, 'id' | 'url'>, seems: Tile['seems']) => void db.prepare('UPDATE tiles SET seems = ? WHERE id = ? AND url = ?').run(seems, t.id, t.url);

export const removeTile = (id: number) => void db.prepare('DELETE FROM tiles WHERE id = ?').run(id);

/** The order of the apps that people start with. */
export function arrangeDefault(order: number[]) {
	const place = db.prepare('UPDATE tiles SET menu_position = ? WHERE id = ?');
	const all = defaultOrder();
	atomically(() => [...new Set([...order.filter((id) => all.includes(id)), ...all])].forEach((id, i) => place.run(i + 1, id)));
}
