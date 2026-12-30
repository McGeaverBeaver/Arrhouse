import { fail, redirect } from '@sveltejs/kit';
import { audit, getSecret, getSetting, setSecret, setSetting } from '#lib/server/db.ts';
import { isRestored, settingUp } from '#lib/server/first.ts';
import { looked } from '#lib/server/backups.ts';
import { restoreActions } from '#lib/server/restore-form.ts';
import { text } from '#lib/server/form.ts';
import { issuerAt, oidcReady } from '#lib/server/oidc.ts';
import { serverOn, switchOidc, switchServer } from '#lib/server/server-login.ts';
import { bothParts, cleanUrl, isUsed, listConnections, mediaServer, saveConnection, serverName, SERVICES, testConnection, typedKey, type MediaServer } from '#lib/server/services/connections.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { FINDABLE, lookAround, type Findable } from '#lib/server/services/look.ts';
import { changeServer, connectionChanged, fillFromSeerr, offeredServers, PLEX_SAYS, takeServer, usePlex } from '#lib/server/services/setup.ts';
import { oidcSettings, saveOidcSettings } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

/** hooks.server.ts only lets the person with the code in here, and nobody once the site has an admin. */

const STEPS = ['plex', 'apps', 'people', 'restore'] as const;

export const load: PageServerLoad = ({ url, locals }) => {
	const outcome = url.searchParams.get('plex') ?? '';
	const all = listConnections();
	const kind = mediaServer();
	const main = all.find((c) => c.id === kind)!;
	const servers = offeredServers(locals.user!.id);
	const asked = STEPS.find((s) => s === url.searchParams.get('step'));
	// Everything else needs to know which server it is about.
	const step = !settingUp() ? 'ready' : asked === 'restore' ? 'restore' : !main.hasKey || servers.length ? 'plex' : (asked ?? (isRestored() ? 'people' : 'apps'));
	const { issuer, clientId } = oidcSettings();
	return {
		step, servers, backup: step === 'restore' ? looked(locals.user!) : null, origin: url.origin, withServer: serverOn(), kind, publicUrl: getSetting('jellyfin_public'),
		main: { hasKey: main.hasKey, example: main.example, url: main.url, ok: outcome === 'connected', message: Object.hasOwn(PLEX_SAYS, outcome) ? PLEX_SAYS[outcome] : '' },
		// Seerr first, because it brings Sonarr and Radarr along.
		apps: FINDABLE.filter(isUsed).map((id) => { const { name, use, hasKey, example, isLogin } = all.find((c) => c.id === id)!; return { id, name, use, hasKey, example, isLogin }; }),
		found: step === 'apps' ? lookAround() : null,
		openid: { on: url.searchParams.get('with') === 'openid', issuer, clientId, ready: oidcReady(), redirectUri: `${url.origin}/auth/callback` }
	};
};

const no = (id: string, message: string) => fail(400, { id, ok: false, message });

export const actions: Actions = {
	...restoreActions(() => !isRestored()),
	/** Which kind of server this site is about. */
	media: async ({ request, locals }) => {
		const to = text(await request.formData(), 'to') === 'jellyfin' ? 'jellyfin' : 'plex';
		if (to !== mediaServer()) {
			changeServer(to);
			audit(locals.user!.name, `Changed the media server to ${serverName()}`);
		}
		redirect(303, '/setup');
	},
	server: async ({ request, locals }) => {
		const chosen = takeServer(locals.user!.id, text(await request.formData(), 'server', 200));
		if (!chosen) return no('plex', 'That took too long. Please sign in with Plex again.');
		const result = await usePlex(chosen.server, chosen.token);
		if (!result.ok) return no('plex', result.message);
		audit(locals.user!.name, 'Connected Plex by signing in');
		redirect(303, '/setup?step=apps');
	},
	/** Connects one app, and only keeps what works. */
	connect: async ({ request, locals }) => {
		const data = await request.formData();
		const id = text(data, 'id');
		if (id !== mediaServer() && !FINDABLE.includes(id as Findable)) return no('', 'That didn’t work. Reload the page and try again.');
		const service = id as Findable | MediaServer;
		const url = cleanUrl(text(data, 'url', 500));
		if (!url) return no(id, `Enter a full address, such as ${SERVICES[service].example}`);
		if (service === 'seerr' && !data.has('key')) {
			const { ok, lines, saved } = await fillFromSeerr(url, true);
			for (const s of saved) audit(locals.user!.name, `Saved the ${SERVICES[s].name} connection`);
			return saved.includes('seerr') ? { id, ok, message: lines.join(' ') } : fail(400, { id, ok: false, message: lines.join(' '), byHand: true });
		}
		const key = typedKey(service, text(data, 'key', 500), text(data, 'secret', 500), false);
		if (key === null) return no(id, bothParts(service));
		if (!key) return no(id, 'Enter the key too.');
		const result = await testConnection(service, url, key);
		if (!result.ok) return no(id, result.message);
		const open = text(data, 'public', 500);
		if (service === 'jellyfin') {
			if (open && !cleanUrl(open)) return no(id, 'Enter the full address that people open, such as https://jellyfin.example.com');
			setSetting('jellyfin_public', cleanUrl(open) ?? '');
		}
		saveConnection(service, url, key);
		connectionChanged(service);
		audit(locals.user!.name, `Saved the ${SERVICES[service].name} connection`);
		// The first step is done then, also for who came back to it.
		if (service === mediaServer()) redirect(303, '/setup?step=apps');
		return { id, ok: true, message: result.message };
	},
	/** Turns on signing in with the media server, and goes there right away. */
	theirs: async ({ locals }) => {
		try {
			await switchServer(true);
		} catch (error) {
			console.error(`Sign-in with ${serverName()} could not be turned on:`, error instanceof Error ? error.message : error);
			return no('people', mediaServer() === 'jellyfin' ? 'Jellyfin didn’t answer. Try again in a moment.' : 'Plex didn’t say who your server is shared with. Try again in a moment. Plex has to be connected with the account that owns the server.');
		}
		audit(locals.user!.name, `Turned signing in with ${serverName()} on`);
		redirect(303, `/auth/login?with=${mediaServer()}&next=%2Fsetup`);
	},
	openid: async ({ request, locals }) => {
		const data = await request.formData();
		const typed = cleanUrl(text(data, 'issuer', 500));
		const [clientId, secret, adminGroups] = [text(data, 'clientId'), text(data, 'secret', 500), text(data, 'adminGroups', 500)];
		if (!typed) return no('openid', 'Enter the full address of the provider.');
		if (!clientId) return no('openid', 'Enter the client ID.');
		if (!adminGroups) return no('openid', 'Enter the group that you are in yourself.');
		let issuer;
		try {
			issuer = await issuerAt(typed);
		} catch (error) {
			return no('openid', error instanceof ServiceError ? error.message : 'The provider didn’t answer.');
		}
		const before = oidcSettings().issuer;
		if (!secret && getSecret('oidc') && new URL(before).origin !== new URL(issuer).origin) return no('openid', 'The address changed, so please enter the client secret again.');
		saveOidcSettings({ issuer, clientId, adminGroups, familyGroups: text(data, 'familyGroups', 500), viewerGroups: text(data, 'viewerGroups', 500) });
		if (secret) setSecret('oidc', secret);
		switchOidc(true);
		audit(locals.user!.name, 'Changed the sign-in settings');
		redirect(303, '/auth/login?test');
	}
};

