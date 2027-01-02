import type { Role } from '#lib/types.ts';
import { audit, db, getSetting, setSetting } from './db.js';
import { agreeWithSeerr, rulesFor } from './rules.js';
import { mediaServer } from './services/connections.js';
import { accountNumber } from './services/media.js';
import { accountFor, accountHas, forgetAccounts, importAccount, seerrReady } from './services/seerr.js';

/**
 * Whoever signs in here gets an account in Seerr too, so that they can ask for something. Seerr makes it itself, from the account on
 * the media server, with the permissions and limits that are its default for new people.
 */
interface Person { id: string; name: string; email: string; role: Role; kind?: string }

export const givingAccounts = () => getSetting('seerr_accounts') !== 'off';
export const giveAccounts = (on: boolean) => setSetting('seerr_accounts', on ? '' : 'off');

/** After an attempt that made nothing, this one waits. Every page looks. */
const REST = 30 * 60_000;
const SHORT = 2 * 60_000;
const rests = new Map<string, number>();
const running = new Map<string, Promise<boolean>>();

async function make(person: Person): Promise<boolean> {
	rests.set(person.id, Date.now() + REST);
	try {
		// The number of somebody's own account, never a guess.
		const number = await accountNumber(person);
		// Somebody may have added them in Seerr a moment ago.
		forgetAccounts();
		if (!number || (await accountFor(person)) || (await accountHas(number))) return false;
		const id = await importAccount(mediaServer(), number);
		if (id === null) return false;
		sawAccount(person.id);
		audit(person.name, 'Got an account in Seerr');
		await agreeWithSeerr(id).catch(() => {});
		return true;
	} catch (error) {
		rests.set(person.id, Date.now() + SHORT);
		console.error('An account in Seerr could not be made:', error instanceof Error ? error.message : error);
		return false;
	}
}

/** Says whether there is one now. Whoever had one before gets no other: what an admin deletes in Seerr stays deleted. */
export async function giveAccount(person: Person): Promise<boolean> {
	if (!seerrReady() || !givingAccounts() || person.kind === 'local' || (rests.get(person.id) ?? 0) > Date.now()) return running.get(person.id) ?? false;
	const row = db.prepare('SELECT seerr_made, seerr_user FROM users WHERE id = ?').get(person.id) as { seerr_made: number; seerr_user: number } | undefined;
	if (!row || row.seerr_made || row.seerr_user) return false;
	const rules = rulesFor(person);
	if (rules.movies === 'no' && rules.shows === 'no') return false;
	const now = running.get(person.id) ?? make(person).finally(() => running.delete(person.id));
	running.set(person.id, now);
	return now;
}
/** Somebody who has one isn't given another after an admin deleted it, whoever made the first. */
export function sawAccount(id: string) {
	// Looked up each time, because a backup that is put back brings its own rows.
	if (db.prepare('SELECT 1 FROM users WHERE id = ? AND seerr_made = 0').get(id)) db.prepare('UPDATE users SET seerr_made = 1 WHERE id = ?').run(id);
}
/** Also for people who haven't been here for a while. */
export async function lookForAccounts() {
	if (!seerrReady()) return;
	const people = db.prepare('SELECT id, email FROM users WHERE seerr_made = 0').all() as { id: string; email: string }[];
	for (const p of people) if (await accountFor(p)) sawAccount(p.id);
}
/** Nobody waits long for a page. */
export const soonAccount = (person: Person) => Promise.race([giveAccount(person), new Promise<boolean>((go) => setTimeout(go, 2500, false).unref())]);
export const forgetRests = () => rests.clear();
