import { fail } from '@sveltejs/kit';
import { audit, getSecret, hasSecret, setSecret } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { oidcOn, accountIdOf, serverMoved, serverOn, switchOidc, switchServer } from '#lib/server/server-login.ts';
import { cleanUrl, mediaServer, serverName } from '#lib/server/services/connections.ts';
import { mediaReady } from '#lib/server/services/media.ts';
import { mayGive } from '#lib/server/owner.ts';
import { groupRoles, roleFor, roleName, saveGroups, split, withGroups, type RoleInfo } from '#lib/server/roles.ts';
import { issuerAt, oidcReady } from '#lib/server/oidc.ts';
import { oidcSettings, saveOidcSettings } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

/** Who is an admin is for the owner, and so is a role that lets people do more than whoever is looking may do. */
const theirs = (locals: App.Locals, r: RoleInfo) => locals.owner || (r.id !== 'admin' && mayGive(locals, r.to ?? r.id));

export const load: PageServerLoad = async ({ url, locals }) => ({
	oidc: { issuer: oidcSettings().issuer, clientId: oidcSettings().clientId },
	/** What gives which role. */
	roles: groupRoles().filter((r) => theirs(locals, r)).map((r) => ({ id: r.id, groups: r.groups, name: roleName(r.to ?? r.id), was: r.to ? r.name : '' })),
	hasSecret: hasSecret('oidc'),
	ready: oidcReady(),
	ways: { authentik: oidcOn(), server: serverOn() },
	/** How whoever looks at this is signed in now, and whether the other way opens their account too. */
	using: locals.user!.kind === mediaServer() ? 'server' : locals.user!.kind === 'oidc' ? 'authentik' : '',
	canSwap: locals.user!.kind === mediaServer() || accountIdOf(locals.user!.id) !== '',
	serverReady: mediaReady(),
	moved: await serverMoved(),
	redirectUri: `${url.origin}/auth/callback`
});

export const actions: Actions = {
	/** Turns a way to sign in on or off. One always stays, and it's one that is known to work for whoever does this. */
	ways: async ({ request, locals }) => {
		const data = await request.formData();
		const user = locals.user!;
		const [way, on] = [text(data, 'way'), data.get('on') === '1'];
		const no = (message: string) => fail(400, { ok: false, way: true, message });
		if (!locals.owner) return fail(403, { ok: false, way: true, message: 'Only the owner can change this.' });
		if (way !== 'server' && way !== 'authentik') return no('That didn’t work. Reload the page and try again.');
		const name = way === 'server' ? serverName() : 'authentik';
		if (!on) {
			if (!(way === 'server' ? oidcOn() : serverOn())) return no('This is the only way to sign in, so it has to stay on.');
			if (user.kind === (way === 'server' ? mediaServer() : 'oidc')) return no(`You’re signed in with ${name} now. Sign in the other way first, so you know that works for you.`);
		}
		try {
			if (way === 'server') await switchServer(on);
			else switchOidc(on);
		} catch (error) {
			console.error(`Sign-in with ${name} could not be turned on:`, error instanceof Error ? error.message : error);
			return no(mediaServer() === 'jellyfin' ? 'Jellyfin didn’t answer, so nothing changed. Check it in Connections.' : 'Plex didn’t say who your server is shared with, so nothing changed. Check Plex in Connections. It has to be connected with the account that owns the server.');
		}
		audit(user.name, `Turned signing in with ${name} ${on ? 'on' : 'off'}`);
		return { ok: true, way: true, message: on ? `People can sign in with ${name} now.` : `Signing in with ${name} is off, and everyone who used it was signed out.` };
	},
	save: async ({ request, locals }) => {
		const data = await request.formData();
		const user = locals.user!;
		const old = oidcSettings();
		const before = groupRoles();
		const list = withGroups(Object.fromEntries(groupRoles().filter((r) => data.has(`groups-${r.id}`) && theirs(locals, r)).map((r) => [r.id, text(data, `groups-${r.id}`, 500)])));
		if (!locals.owner) {
			// Someone who came in another way has no groups here, so nobody could tell whether this changes their own role.
			if (user.kind !== 'oidc') return fail(400, { id: 'authentik', ok: false, message: 'Sign in with authentik first. Then you can change the groups.' });
			// Whoever decides where sign-ins come from, or who is an admin, could make themselves anyone.
			const next = roleFor(user.groups, list);
			if (next && next !== 'viewer' && next !== user.role) return fail(400, { id: 'authentik', ok: false, message: 'That would change your own role. Ask the owner to change it.' });
			// Someone who loses a role falls back to an earlier one, and that may be one that only the owner can give.
			const above = before.findIndex((r) => !theirs(locals, r));
			const less = before.find((r, i) => i > above && above >= 0 && split(r.groups).some((g) => !split(list[i].groups).includes(g)));
			if (less) return fail(400, { id: 'authentik', ok: false, message: `Only the owner can take groups away from ${roleName(less.to ?? less.id)}, because people could then get a role that may do more.` });
			saveGroups(list);
			audit(user.name, 'Changed which authentik groups may sign in');
			return { id: 'authentik', ok: true, message: 'Saved.' };
		}
		const issuer = cleanUrl(text(data, 'issuer', 500));
		if (!issuer) return fail(400, { id: 'authentik', ok: false, message: 'Enter the full OpenID Configuration Issuer address from authentik.' });
		const secret = text(data, 'secret', 500);
		if (!secret && getSecret('oidc') && new URL(old.issuer).origin !== new URL(issuer).origin)
			return fail(400, { id: 'authentik', ok: false, message: 'The address changed, so please enter the client secret again.' });
		const next = {
			// While it doesn't answer, it is most likely authentik, whose address ends with a slash.
			issuer: await issuerAt(issuer).catch(() => issuer + '/'),
			clientId: text(data, 'clientId')
		};
		if (!next.clientId) return fail(400, { id: 'authentik', ok: false, message: 'Enter the client ID.' });
		if (!split(list.at(-1)!.groups).length) return fail(400, { id: 'authentik', ok: false, message: 'Enter at least one group for admins. Without one, nobody could manage this site.' });
		saveOidcSettings({ ...old, ...next });
		saveGroups(list);
		if (secret) setSecret('oidc', secret);
		audit(user.name, 'Changed the authentik sign-in settings');
		return { id: 'authentik', ok: true, message: 'Saved. Now run a test sign-in.' };
	}
};
