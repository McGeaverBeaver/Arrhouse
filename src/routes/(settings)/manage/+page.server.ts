import { fail } from '@sveltejs/kit';
import { audit, getSecret, getSetting, setSetting } from '#lib/server/db.ts';
import { EXAMPLE } from '#lib/server/env.ts';
import { text } from '#lib/server/form.ts';
import { plexLimit } from '#lib/server/services/capacity.ts';
import { cleanUrl, connection, isService, isUsed, listConnections, mediaServer, removeConnection, saveConnection, serverName, SERVICES, testConnection, type ServiceId } from '#lib/server/services/connections.ts';
import { internet, settle, unsettle } from '#lib/server/services/internet.ts';
import { syncStatus } from '#lib/server/services/media.ts';
import { ServiceError } from '#lib/server/services/http.ts';
import { goesByName } from '#lib/server/services/look.ts';
import { changeServer, connectionChanged, fillFromSeerr, keepJellyfinLogin, offeredServers, PLEX_SAYS, takeServer, useNumbers, usePlex } from '#lib/server/services/setup.ts';
import { allTiles } from '#lib/server/tiles.ts';
import type { Actions, PageServerLoad } from './$types';

function check(id: ServiceId) {
	const c = connection(id);
	return c && testConnection(id, c.url, c.key);
}

/** Connections that go by a name. Signing in with Jellyfin holds on to its address, so only the owner moves that one. The certificate of OPNsense can be for its name. */
const byName = (owner: boolean) => listConnections().filter((c) => c.hasKey && c.url && c.id !== 'opnsense' && goesByName(c.url) && (owner || c.id !== 'jellyfin')).map((c) => c.id);

export const load: PageServerLoad = ({ url, locals }) => {
	const outcome = url.searchParams.get('plex') ?? '';
	const { at, error, busy } = syncStatus();
	const connections = listConnections();
	return {
		connections, byName: byName(locals.owner).map((id) => SERVICES[id].name), kind: mediaServer(), publicUrl: getSetting('jellyfin_public'),
		/** Whoever came in with the account of the server would be out after going to another one. */
		mayChange: locals.owner && locals.user!.kind !== mediaServer(),
		owner: locals.owner, internet: internet(), limit: plexLimit(),
		// Asked now, and sent after the page: a saved key says nothing about whether it still works.
		health: Object.fromEntries(connections.map((c) => [c.id, check(c.id)])) as Record<ServiceId, Promise<{ ok: boolean; message: string }> | null>,
		apps: allTiles().map(({ id, name }) => ({ id, name })),
		plex: { ok: outcome === 'connected', message: Object.hasOwn(PLEX_SAYS, outcome) ? PLEX_SAYS[outcome] : '', servers: offeredServers(locals.user!.id) },
		library: { error, busy, at: at ? new Date(at).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }) : '' }
	};
};

async function read(data: FormData) {
	const id = data.get('id');
	if (!isService(id) || !isUsed(id)) return { stop: fail(400, { id: '', ok: false, message: 'Unknown service.' }) };
	const no = (message: string) => ({ stop: fail(400, { id, ok: false, message }) });
	const url = cleanUrl(text(data, 'url', 500));
	if (!url) return no(`Enter a full address, such as ${SERVICES[id].example}`);
	const parts = 'secretLabel' in SERVICES[id] ? [text(data, 'key', 500), text(data, 'secret', 500)] : null;
	if (parts && !parts[0] !== !parts[1]) return no('Enter both the key and the secret.');
	const typed = parts ? parts.filter(Boolean).join(':') : text(data, 'key', 500);
	// The box comes a moment after the rest of the form, so it can be missing.
	const speed = data.has('speed') ? text(data, 'speed', 12) : getSetting('opnsense_speed');
	if (id === 'opnsense' && !/^[1-9]\d{0,5}$/.test(speed) && (speed || !['set', 'unknown'].includes((await plexLimit()).state))) return no('Enter the upload speed of your internet in Mbps, such as 50.');
	const saved = getSetting(`url:${id}`);
	// A saved key only ever goes to the address it was saved for.
	const sameHost = saved !== '' && new URL(saved).origin === new URL(url).origin;
	const key = typed || (sameHost ? getSecret(id) : '');
	if (!key) return no(saved && !sameHost ? 'The address changed, so please enter the key again.' : 'Enter the key too.');
	const typedPublic = text(data, 'public', 500);
	const open = typedPublic ? cleanUrl(typedPublic) : '';
	if (open === null) return no(`Enter the full address that people open, such as https://jellyfin.${EXAMPLE}`);
	const app = Number(text(data, 'app', 12));
	return { open, speed, way: text(data, 'way', 40), id, url, key, typed, app: allTiles().some((t) => t.id === app) ? String(app) : '' };
}

export const actions: Actions = {
	/** From Plex to Jellyfin, or back. */
	media: async ({ request, locals }) => {
		const to = text(await request.formData(), 'to') === 'jellyfin' ? 'jellyfin' : 'plex';
		const no = (message: string) => fail(400, { id: 'quick-media', ok: false, message });
		if (!locals.owner) return no('Only the owner can change this.');
		if (locals.user!.kind === mediaServer()) return no(`You’re signed in with ${serverName()} now, and that stops working. Sign in another way first.`);
		if (to === mediaServer()) return { id: 'quick-media', ok: true, message: `This site already uses ${serverName()}.` };
		changeServer(to);
		audit(locals.user!.name, `Changed the media server to ${serverName()}`);
		return { id: 'quick-media', ok: true, message: connection(to) ? `This site uses ${serverName()} now.` : `This site uses ${serverName()} now. Connect it here.` };
	},
	phone: async ({ request }) => {
		const on = (await request.formData()).has('plexApp');
		setSetting('plex_app', on ? '' : 'off');
		return { id: 'quick-phone', ok: true, message: on ? 'Phones open the Plex app.' : 'Phones open the Plex website.' };
	},
	server: async ({ request, locals }) => {
		const chosen = takeServer(locals.user!.id, text(await request.formData(), 'server', 200));
		if (!chosen) return fail(400, { id: 'quick-plex', ok: false, message: 'That took too long. Please sign in with Plex again.' });
		const result = await usePlex(chosen.server, chosen.token);
		if (result.ok) audit(locals.user!.name, 'Connected Plex by signing in');
		return { id: 'quick-plex', ...result };
	},
	fill: async ({ request, locals }) => {
		const url = cleanUrl(text(await request.formData(), 'url', 500));
		if (!url) return fail(400, { id: 'quick-seerr', ok: false, message: `Enter a full address, such as ${SERVICES.seerr.example}` });
		const { ok, lines, saved } = await fillFromSeerr(url, locals.owner);
		for (const id of saved) audit(locals.user!.name, `Saved the ${SERVICES[id].name} connection`);
		return { id: 'quick-seerr', ok, message: lines.join(' ') };
	},
	numbers: async ({ locals }) => {
		const ids = byName(locals.owner);
		if (!ids.length) return { id: 'quick-numbers', ok: true, message: 'Nothing goes by a name anymore.' };
		const { ok, lines, saved } = await useNumbers(ids);
		for (const id of saved) audit(locals.user!.name, `Saved the ${SERVICES[id].name} connection`);
		if (saved.includes('jellyfin')) await keepJellyfinLogin();
		return { id: 'quick-numbers', ok, message: lines.join(' ') };
	},
	test: async ({ request }) => {
		const form = await read(await request.formData());
		if (form.stop) return form.stop;
		return { id: form.id, ...(await testConnection(form.id, form.url, form.key)) };
	},
	save: async ({ request, locals }) => {
		const form = await read(await request.formData());
		if (form.stop) return form.stop;
		saveConnection(form.id, form.url, form.typed);
		if (form.id === 'jellyfin') setSetting('jellyfin_public', form.open);
		if ('row' in SERVICES[form.id]) setSetting(`app:${form.id}`, form.app);
		if (form.id === 'opnsense') {
			setSetting('opnsense_speed', form.speed);
			if (/^\w+$/.test(form.way)) setSetting('opnsense_interface', form.way);
		}
		audit(locals.user!.name, `Saved the ${SERVICES[form.id].name} connection`);
		const result = await (form.id === 'opnsense' ? settle(form.url, form.key, form.typed !== '') : testConnection(form.id, form.url, form.key));
		connectionChanged(form.id);
		if (form.id === 'jellyfin' && locals.owner && result.ok) await keepJellyfinLogin();
		return { id: form.id, ok: result.ok, message: result.ok ? `Saved. ${result.message}` : `Saved, but there is a problem. ${result.message}` };
	},
	remove: async ({ request, locals }) => {
		const id = (await request.formData()).get('id');
		if (!isService(id)) return fail(400, { id: '', ok: false, message: 'Unknown service.' });
		removeConnection(id);
		if (id === 'opnsense') unsettle();
		audit(locals.user!.name, `Removed the ${SERVICES[id].name} connection`);
		connectionChanged(id);
		return { id, ok: true, message: 'Removed.' };
	}
};
