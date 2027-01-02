import { fail } from '@sveltejs/kit';
import { SITE_PARTS, type Role } from '#lib/types.ts';
import { inWords } from '#lib/rights.ts';
import { PART_NAMES } from '#lib/menus.ts';
import { audit, db } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { giveParts, givenTo, hasLibrary, isOwner, mayGive, mayRoles, ownerStatus } from '#lib/server/owner.ts';
import { everyonesRules, briefly, inWords as rulesInWords, ownRules, readRules, agreeWithSeerr, saveEveryones, saveOwn, standing, strangers, used } from '#lib/server/rules.ts';
import { isServerOnly, rightsIn, roleName, roles } from '#lib/server/roles.ts';
import { setServerRole } from '#lib/server/server-login.ts';
import { isAboveRules } from '#lib/server/services/permissions.ts';
import { ago, plural } from '#lib/server/text.ts';
import { giveAccounts, givingAccounts } from '#lib/server/seerr-accounts.ts';
import { mediaServer, serverName } from '#lib/server/services/connections.ts';
import { historyReady } from '#lib/server/services/history.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { invite } from '#lib/server/services/invites.ts';
import { linkedTo } from '#lib/server/services/linked.ts';
import { accountsThere, mediaReady, sectionsFor } from '#lib/server/services/media.ts';
import { accountFor, forgetAccounts, accountName, accounts, seerrReady } from '#lib/server/services/seerr.ts';
import type { Actions, PageServerLoad } from './$types';

interface User { id: string; name: string; email: string; role: Role; plex_account: string; seerr_user: number; last_seen: number; signed_in: number; rules: string; parts: string; plex_id: string; plex_role: Role }

const when = (at: number) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const load: PageServerLoad = async ({ locals }) => {
	const users = db.prepare('SELECT * FROM users ORDER BY last_seen DESC').all() as unknown as User[];
	// What Seerr allows may have been changed there a moment ago.
	forgetAccounts();
	const everyone = everyonesRules();
	const seerr = seerrReady() ? await accounts().catch(() => null) : null;
	return {
		seerr: seerr?.map((a) => ({ id: a.id, name: accountName(a) === a.email ? a.email : `${accountName(a)} (${a.email})` })) ?? null,
		serverRoles: serverRoles(locals), roles: roles().map(({ id, name }) => ({ id, name, does: id === 'admin' ? '' : inWords(rightsIn(id)) })),
		mayRoles: mayRoles(locals),
		// Someone who isn't an admin has these limits themselves.
		history: locals.user!.role === 'admin' && historyReady(),
		mayInvite: locals.user!.role === 'admin' && mediaReady(),
		mayEveryone: mayRoles(locals),
		// Until the owner is known every admin manages everything, so there is nothing to give.
		giving: locals.owner && ownerStatus().known ? PART_NAMES : null,
		givingAccounts: givingAccounts(), everyone, everyoneWords: rulesInWords(everyone),
		strangers: seerr ? (await strangers().catch(() => [])).map(accountName).sort((a, b) => a.localeCompare(b)) : [],
		accounts: await accountsThere(), byEmail: mediaServer() === 'plex',
		people: await Promise.all(
			users.map(async (u) => {
				const own = ownRules(u);
				const linked = linkedTo(u.id);
				const rules = own ?? everyone;
				const account = seerr ? await accountFor(u).catch(() => null) : null;
				const limits = u.role === 'admin' ? [] : [
					...(account && rules.movieMax && standing(u, account, 'movie').itself ? [`${used(u.id, 'movie', rules.days)} of ${plural(rules.movieMax, 'movie')}`] : []),
					...(account && rules.seasonMax && standing(u, account, 'tv').itself ? [`${used(u.id, 'tv', rules.days)} of ${plural(rules.seasonMax, 'season')}`] : [])
				];
				return {
				withServer: linked.own !== '', serverOnly: isServerOnly(u.id), serverRole: u.plex_role,
				owns: isOwner(u.id), parts: givenTo(u.parts), library: hasLibrary(u.role, u.parts), locked: locked(locals, u.id),
				id: u.id, name: u.name, email: u.email, role: u.role, by: u.id.startsWith('jellyfin:') ? 'Jellyfin' : 'Plex', picked: linked.picked, // Someone who is using the site is noted once every 15 minutes.
				seen: !u.last_seen ? '' : Date.now() - u.last_seen < 16 * 60_000 ? 'just now' : ago(u.last_seen), signedIn: u.signed_in ? when(u.signed_in) : '',
				own: own !== null, rules, short: own && u.role !== 'admin' ? briefly(own) : '', used: limits.length ? `${limits.join(' and ')} approved automatically in the last ${plural(rules.days, 'day')}` : '',
				above: u.role !== 'admin' && account !== null && isAboveRules(account.permissions),
				seerr: u.seerr_user, asks: seerr ? account !== null : true,
				matched: (await sectionsFor(u)).matched
				};
			})
		)
	};
};

/** Managing people is not a way to get more yourself, or to touch the owner. */
const locked = (locals: App.Locals, id: string) => !locals.owner && (id === locals.user!.id || isOwner(id));

/** What someone may be when they sign in with an account on the server. Only the owner makes admins, admins give the other roles, and nobody gives more than they have. */
const serverRoles = (locals: App.Locals): Role[] => roles().map((r) => r.id).filter((id) => locals.owner || (id !== 'admin' && mayGive(locals, id) && (locals.user!.role === 'admin' || id === 'viewer' || id === locals.user!.role)));

/** For admins only, also when somebody else may manage people. A password is in this answer and nowhere else. */
async function sendInvite(data: FormData, by: string) {
	const id = 'invite';
	const who = text(data, 'who');
	const libraries = data.getAll('library').map(String);
	if (!who || who.length > 100 || /\p{Cc}/u.test(who)) return fail(400, { id, ok: false, message: mediaServer() === 'jellyfin' ? 'Enter a username.' : 'Enter their email or Plex username.' });
	if (!libraries.length) return fail(400, { id, ok: false, message: 'Pick at least one library.' });
	try {
		const { shelves, password } = await invite(who, libraries);
		audit(by, `${password ? 'Made a Jellyfin account for' : 'Invited'} ${who}${password ? '' : ' to Plex'}, with ${shelves.join(', ')}`);
		return { id, ok: true, message: password ? '' : `Invite sent to ${who}.`, account: password ? { name: who, password } : undefined };
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		return fail(502, { id, ok: false, message: error.message });
	}
}

const WRONG = 'Check the numbers. Limits go from 0 to 999, and days from 1 to 365.';

async function tellSeerr(): Promise<string> {
	const { changed, failed } = await agreeWithSeerr().catch(() => ({ changed: 0, failed: 1 }));
	if (failed) return 'Saved here, but Seerr didn’t take the change yet. It is tried again every few minutes, and until then requests under these rules are turned away.';
	return changed ? `Saved. Seerr was updated for ${plural(changed, 'person', 'people')}.` : 'Saved.';
}

export const actions: Actions = {
	default: async ({ request, locals, setHeaders }) => {
		const data = await request.formData();
		const id = text(data, 'id');
		if (id === 'invite') {
			if (locals.user!.role !== 'admin') return fail(403, { id, ok: false, message: 'Only admins can invite people.' });
			setHeaders({ 'cache-control': 'no-store' });
			return sendInvite(data, locals.user!.name);
		}
		if (id === 'everyone') {
			if (!locals.owner && locals.user!.role !== 'admin') return fail(403, { id, ok: false, message: 'These limits are yours too, so an admin has to change them.' });
			const rules = readRules(data);
			if (!rules) return fail(400, { id, ok: false, message: WRONG });
			saveEveryones(rules);
			if (data.has('accounts') && (data.getAll('accounts').at(-1) === '1') !== givingAccounts()) {
				giveAccounts(!givingAccounts());
				audit(locals.user!.name, `Turned making Seerr accounts for new people ${givingAccounts() ? 'on' : 'off'}`);
			}
			audit(locals.user!.name, `Changed what everyone may do. ${rulesInWords(rules)}`);
			return { id, ok: true, message: await tellSeerr() };
		}
		if (locked(locals, id)) return fail(403, { id, ok: false, message: isOwner(id) ? 'Only the owner can change this.' : 'You can’t change your own account. Ask the owner.' });
		const giving = data.has('giving');
		if (giving && !(locals.owner && ownerStatus().known && !isOwner(id))) return fail(403, { id, ok: false, message: 'Only the owner can decide who manages the site.' });
		const account = text(data, 'account');
		const user = db.prepare('SELECT name, role FROM users WHERE id = ?').get(id) as { name: string; role: Role } | undefined;
		if (!user || (account && !(await accountsThere()).some((a) => a.id === account))) return fail(400, { id, ok: false, message: 'That didn’t work. Reload the page and try again.' });
		const seerr = Number(text(data, 'seerr')) || 0;
		const before = db.prepare('SELECT parts, plex_id, plex_role, plex_account, seerr_user FROM users WHERE id = ?').get(id) as { plex_id: string; plex_role: Role; parts: string; plex_account: string; seerr_user: number };
		const list = seerr && seerr !== before.seerr_user ? await accounts().catch(() => []) : null;
		if (list && !list.some((a) => a.id === seerr)) return fail(400, { id, ok: false, message: 'That didn’t work. Reload the page and try again.' });
		// A field that isn't on the page keeps its value.
		const pickedNow = data.has('account') ? account : before.plex_account;
		const seerrNow = data.has('seerr') ? seerr : before.seerr_user;
		const role = (text(data, 'serverRole') || before.plex_role) as Role;
		const roleChanged = role !== before.plex_role;
		if (roleChanged && (!before.plex_id || isOwner(id) || ![role, before.plex_role].every((r) => serverRoles(locals).includes(r)))) return fail(403, { id, ok: false, message: 'Only the owner can change this.' });
		// Everything is checked before anything is saved.
		const ruled = data.has('rules') && user.role !== 'admin';
		const own = ruled && data.get('rules') === 'own' ? readRules(data) : null;
		if (ruled && data.get('rules') === 'own' && !own) return fail(400, { id, ok: false, message: WRONG });
		db.prepare('UPDATE users SET plex_account = ?, seerr_user = ? WHERE id = ?').run(pickedNow, seerrNow, id);
		if (roleChanged) {
			setServerRole(id, role);
			audit(locals.user!.name, `Gave ${user.name} the role ${roleName(role)} for signing in with ${serverName()}`);
		}
		if (giving) {
			const parts = SITE_PARTS.filter((p) => data.getAll('part').includes(p));
			const had = hasLibrary(user.role, before.parts);
			const library = data.has('givingLibrary') ? data.has('library') : had;
			if (library !== had) audit(locals.user!.name, library ? `Made ${user.name} a library manager` : `${user.name} is no longer a library manager`);
			giveParts(id, user.role, parts, library);
			if (parts.join() !== givenTo(before.parts).join()) {
				audit(locals.user!.name, parts.length ? `Let ${user.name} manage ${PART_NAMES.filter((p) => parts.includes(p.part)).map((p) => p.name).join(', ')}` : `${user.name} no longer manages any of the site’s settings`);
			}
		}
		if (pickedNow !== before.plex_account) audit(locals.user!.name, pickedNow ? `Linked ${user.name} to the ${serverName()} account ${(await accountsThere()).find((a) => a.id === pickedNow)?.name ?? pickedNow}` : mediaServer() === 'plex' ? `Set ${user.name} to match Plex by email` : `Unlinked ${user.name} from the Jellyfin account that was picked`);
		if (seerrNow !== before.seerr_user) audit(locals.user!.name, seerrNow ? `Linked ${user.name} to Seerr account ${seerrNow}` : `Set ${user.name} to match Seerr by email`);
		if (ruled) {
			const was = (db.prepare('SELECT rules FROM users WHERE id = ?').get(id) as { rules: string }).rules;
			saveOwn(id, own);
			if (was !== (own ? JSON.stringify(own) : '')) audit(locals.user!.name, own ? `Changed what ${user.name} may do. ${rulesInWords(own)}` : `${user.name} may do the same as everyone`);
		}
		return { id, ok: true, message: ruled || seerrNow !== before.seerr_user ? await tellSeerr() : 'Saved.' };
	}
};
