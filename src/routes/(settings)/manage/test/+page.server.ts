import { fail } from '@sveltejs/kit';
import { audit, setSetting } from '#lib/server/db.ts';
import { text } from '#lib/server/form.ts';
import { addressFrom, answers, directAddress, isUs, MOST_SERVICES, ownServer, portOf, results, saveServices, serverWays, services, testOn, turnServer, type Service } from '#lib/server/tester.ts';
import { allTiles } from '#lib/server/tiles.ts';
import type { Actions, PageServerLoad } from './$types';

/** An address in two parts, as the form has it. The scheme is only told apart when it isn't what the site itself uses. */
const parts = (s: Service) => {
	const url = new URL(s.url);
	return { id: s.id, name: s.name, on: s.on, host: url.protocol === 'http:' && process.env.ORIGIN?.startsWith('https:') ? `http://${url.hostname}` : url.hostname, port: portOf(url) };
};

/** What an admin should know about the addresses of Plex or Jellyfin. The addresses themselves say little, and aren't shown. */
async function how(name: string): Promise<{ ok: boolean; text: string }> {
	const { ways, problem } = await serverWays();
	const has = (kind: string) => ways.some((w) => w.kind === kind);
	if (problem === 'down') return { ok: false, text: 'plex.tv doesn’t answer, so the test skips it for now' };
	if (problem === 'old') return { ok: false, text: 'plex.tv doesn’t answer, so the test uses the last addresses it gave' };
	if (problem === 'unlisted') return { ok: false, text: 'plex.tv doesn’t list your server, so the test skips it. Is it signed in to Plex?' };
	if (problem === 'http') return { ok: false, text: 'It needs an address with https://. Set it in Connections, under “Address that people open”' };
	if (name === 'Jellyfin') return { ok: true, text: 'Uses the address from Connections' };
	if (has('direct')) return { ok: true, text: 'Addresses come from Plex, and stay up to date' };
	return { ok: false, text: `Plex gives no address for away from home${has('relay') ? ', only its slow relay' : ''}. Look at Remote Access in Plex` };
}

export const load: PageServerLoad = () => {
	const own = ownServer();
	const list = services();
	const taken = new Set(list.map((s) => new URL(s.url).origin));
	return {
		on: testOn(), secure: process.env.ORIGIN?.startsWith('https:') ?? false, direct: directAddress(), results: results(30),
		own: own && { ...own, how: how(own.name) },
		services: list.map((s) => ({ ...parts(s), ok: answers(s.url).then((wrong) => wrong) })),
		// What is in the app list already, without having to type it again.
		apps: allTiles().flatMap((t) => {
			const url = URL.parse(t.url);
			return url && !taken.has(url.origin) && typeof addressFrom(url.origin, '') !== 'string' ? [{ name: t.name, host: url.hostname, port: portOf(url) }] : [];
		})
	};
};

export const actions: Actions = {
	save: async ({ request, locals }) => {
		const data = await request.formData();
		const id = Number(text(data, 'id')) || 0;
		const no = (message: string) => fail(400, { id: id || 'new', ok: false, message });
		const name = text(data, 'name', 40).replace(/\s+/g, ' ');
		if (!name) return no('Give it a name. That is all people get to see.');
		const url = addressFrom(text(data, 'host'), text(data, 'port', 10));
		if (typeof url === 'string') return no(url);
		const list = services();
		const old = list.find((s) => s.id === id);
		if (id && !old) return no('That service isn’t there anymore.');
		if (list.some((s) => s !== old && s.name.toLowerCase() === name.toLowerCase())) return no(`There already is one called ${name}.`);
		if (!old && list.length >= MOST_SERVICES) return no(`Up to ${MOST_SERVICES} services fit.`);
		const next = { id: old?.id ?? Math.max(0, ...list.map((s) => s.id)) + 1, name, url: url.origin, on: old?.on ?? true };
		// Not a reason to refuse it: a service can be down, or only answer from elsewhere.
		const wrong = await answers(next.url);
		saveServices(old ? list.map((s) => (s === old ? next : s)) : [...list, next]);
		audit(locals.user!.name, `${old ? 'Changed' : 'Added'} ${name} in the streaming test`);
		return { id: null, ok: true, message: wrong ? `Saved, but from the server it doesn’t answer. ${wrong}` : `Saved. ${name} answers.` };
	},
	remove: async ({ request, locals }) => {
		const id = Number(text(await request.formData(), 'id'));
		const list = services();
		const old = list.find((s) => s.id === id);
		if (old) {
			saveServices(list.filter((s) => s !== old));
			audit(locals.user!.name, `Took ${old.name} out of the streaming test`);
		}
		return { id: null, ok: true, message: 'Removed.' };
	},
	check: async ({ request, locals }) => {
		const data = await request.formData();
		const id = Number(text(data, 'id'));
		const list = services();
		const one = list.find((s) => s.id === id);
		if (one) {
			one.on = data.has('on');
			saveServices(list);
			audit(locals.user!.name, `Turned ${one.name} ${one.on ? 'on' : 'off'} in the streaming test`);
		}
		return { id: null, ok: true, message: '' };
	},
	own: async ({ request, locals }) => {
		const on = (await request.formData()).has('on');
		const own = ownServer();
		if (own) {
			turnServer(on);
			audit(locals.user!.name, `Turned ${own.name} ${on ? 'on' : 'off'} in the streaming test`);
		}
		return { id: null, ok: true, message: '' };
	},
	turn: async ({ request, locals }) => {
		const on = (await request.formData()).has('on');
		setSetting('test_off', on ? '' : '1');
		audit(locals.user!.name, `Turned the streaming test ${on ? 'on' : 'off'}`);
		return { id: null, ok: true, message: '' };
	},
	direct: async ({ request, locals }) => {
		const no = (message: string) => fail(400, { id: 'direct', ok: false, message });
		const said = text(await request.formData(), 'address');
		if (!said) {
			setSetting('test_address', '');
			audit(locals.user!.name, 'Let the streaming test go through this site’s normal address');
			return { id: 'direct', ok: true, message: 'Saved. The test goes through this site’s normal address.' };
		}
		const url = addressFrom(said, '');
		if (typeof url === 'string') return no(url);
		const wrong = await isUs(url.origin);
		if (wrong) return no(`${wrong} Nothing was changed.`);
		setSetting('test_address', url.origin);
		audit(locals.user!.name, 'Gave the streaming test an address of its own');
		return { id: 'direct', ok: true, message: 'Saved. The test uses that address wherever it can be reached.' };
	}
};
