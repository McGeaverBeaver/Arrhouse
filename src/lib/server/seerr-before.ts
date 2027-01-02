import { connection } from './services/connections.js';
import { db } from './db.js';
import type { Account, Before } from './services/seerr.js';

/**
 * What people had in Seerr before this app held something back, so they can get it back. Another Seerr counts its
 * accounts from one again, so each row also says whose account it is.
 */
export interface Row extends Before { account: number; who: string }

/** When the account was made tells two Seerrs apart, and stays the same when somebody gets another email address. */
function whoIs(a: Account): string {
	const made = Math.floor(Date.parse(a.createdAt ?? '') / 1000);
	return [made > 0 && `made:${made}`, a.email && `mail:${encodeURIComponent(a.email.toLowerCase())}`, a.plexId && `plex:${a.plexId}`, a.jellyfinUserId && `jellyfin:${a.jellyfinUserId}`].filter(Boolean).join(' ');
}
const madeOf = (who: string) => who.match(/^made:\d+/)?.[0];
function same(a: string, b: string): boolean {
	const [x, y] = [madeOf(a), madeOf(b)];
	return x && y ? x === y : a === b || a.split(' ').some((part) => part !== '' && b.split(' ').includes(part));
}
const rows = (where = '1', ...values: number[]) => db.prepare(`SELECT account, who, permissions, given FROM seerr_before WHERE ${where}`).all(...values) as unknown as Row[];
const drop = (r: Row) => void db.prepare('DELETE FROM seerr_before WHERE account = ? AND who = ?').run(r.account, r.who);
const add = (r: Row) => void db.prepare('INSERT OR REPLACE INTO seerr_before (account, who, permissions, given) VALUES (?, ?, ?, ?)').run(r.account, r.who, r.permissions, r.given);

export const anyBefore = () => db.prepare('SELECT 1 FROM seerr_before LIMIT 1').get() !== undefined;
/** Rows from before they said whose they are belong to the Seerr that is connected. */
export function beforeOf(a: Account): Row | undefined {
	const [all, who] = [rows('account = ?', a.id), whoIs(a)];
	return all.find((r) => r.who !== '' && same(r.who, who)) ?? all.find((r) => r.who === '');
}
export function keepBefore(a: Account, { permissions, given }: Before) {
	forgetBefore(a);
	add({ account: a.id, who: whoIs(a), permissions, given });
}
export function forgetBefore(a: Account) {
	for (let r = beforeOf(a); r; r = beforeOf(a)) drop(r);
}
/** Says whose it is, when that isn't there yet or has changed. */
export function nameBefore(a: Account, r: Row) {
	if (r.who !== whoIs(a)) keepBefore(a, r);
}

/**
 * For when a backup is put back. Seerr itself doesn't go back with it, so what is known now about an account counts
 * more than what the backup says. Call it before, and what it returns afterwards.
 */
export function holdBefore(): () => void {
	const [now, address] = [rows(), connection('seerr')?.url];
	return () => {
		const still = address === connection('seerr')?.url;
		for (const r of now) {
			if (!madeOf(r.who) && !still) continue;
			for (const old of rows('account = ?', r.account)) if (same(old.who, r.who) || (still && (old.who === '' || r.who === ''))) drop(old);
			add(r);
		}
	};
}
