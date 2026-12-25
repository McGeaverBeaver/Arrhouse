import { connection } from './connections.js';
import { getJson, join } from './http.js';

/**
 * Looks for the other apps, so a new admin doesn't have to type addresses. It only asks the machines that are
 * already known, on each app's usual port, for what the app tells anyone. No key is sent.
 */

export const FINDABLE = ['seerr', 'sonarr', 'radarr', 'tautulli', 'sabnzbd'] as const;
export type Findable = (typeof FINDABLE)[number];

type Says = { version?: string; commitTag?: string; status?: string; result?: string };
const APPS: Record<Findable, { port: number; /** Names a container often has on a shared Docker network. */ names: string[]; path: string; query?: Record<string, string>; is: (r: Says) => boolean }> = {
	seerr: { port: 5055, names: ['seerr', 'jellyseerr', 'overseerr'], path: '/api/v1/status', is: (r) => Boolean(r.version) && r.commitTag !== undefined },
	sonarr: { port: 8989, names: ['sonarr'], path: '/ping', is: (r) => r.status === 'OK' },
	radarr: { port: 7878, names: ['radarr'], path: '/ping', is: (r) => r.status === 'OK' },
	tautulli: { port: 8181, names: ['tautulli'], path: '/status', is: (r) => r.result === 'success' },
	sabnzbd: { port: 8080, names: ['sabnzbd'], path: '/api', query: { mode: 'version', output: 'json' }, is: (r) => Boolean(r.version) }
};

async function answers(id: Findable, url: string): Promise<boolean> {
	const { path, query, is } = APPS[id];
	return getJson<Says | null>(join(url, path, query), {}, 2500).then((r) => r !== null && typeof r === 'object' && is(r), () => false);
}

/** Plex can go by a long name on plex.direct that has the address in it. */
const hostOf = (url: string) => new URL(url).hostname.replace(/^(\d+)-(\d+)-(\d+)-(\d+)\.[\da-f]+\.plex\.direct$/, '$1.$2.$3.$4');

interface DownloadClient { implementation: string; enable?: boolean; fields?: { name: string; value?: unknown }[] }

/** Sonarr and Radarr know where SABnzbd is. They keep its key to themselves. */
async function sabFrom(id: 'sonarr' | 'radarr'): Promise<string[]> {
	const c = connection(id);
	if (!c) return [];
	const list = await getJson<DownloadClient[]>(join(c.url, '/api/v3/downloadclient'), { 'x-api-key': c.key }, 5000).catch(() => []);
	return (Array.isArray(list) ? list : []).filter((d) => d.implementation === 'Sabnzbd').flatMap((d) => {
		const field = (name: string) => d.fields?.find((f) => f.name === name)?.value;
		const said = String(field('host') ?? '');
		const host = ['localhost', '127.0.0.1'].includes(said) ? hostOf(c.url) : said;
		const base = String(field('urlBase') ?? '').replace(/^\/*|\/*$/g, '');
		const url = `${field('useSsl') ? 'https' : 'http'}://${host}:${Number(field('port')) || 8080}${base && `/${base}`}`;
		return host && URL.canParse(url) ? [url] : [];
	});
}

/** The address of each app that answered. */
export async function lookAround(): Promise<Partial<Record<Findable, string>>> {
	const hosts = [...new Set((['plex', ...FINDABLE] as const).flatMap((id) => connection(id)?.url ?? []).map(hostOf))];
	const wanted = FINDABLE.filter((id) => !connection(id));
	const found = await Promise.all(
		wanted.map(async (id) => {
			const told = id === 'sabnzbd' ? (await Promise.all([sabFrom('sonarr'), sabFrom('radarr')])).flat() : [];
			const urls = [...new Set([...told, ...[...hosts, ...APPS[id].names].map((h) => `http://${h}:${process.env[`LOOK_${id.toUpperCase()}`] || APPS[id].port}`)])];
			const good = await Promise.all(urls.map((url) => answers(id, url)));
			return [id, urls.find((_, i) => good[i])] as const;
		})
	);
	return Object.fromEntries(found.filter(([, url]) => url));
}
