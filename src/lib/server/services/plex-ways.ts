import { getSetting, setSetting } from '../db.js';
import { connection } from './connections.js';
import { getJson } from './http.js';
import { plexHeaders, plexTv } from './plextv.js';

/**
 * Where people's own devices find the Plex server. The server tells plex.tv, which hands it to every Plex app, and keeps
 * it right when the address of the house changes. So it is asked again whenever it is needed. What came last is kept for
 * when the internet at home is down: people there may still reach Plex.
 */
export interface PlexWay { uri: string; local: boolean; relay: boolean }
interface Device { clientIdentifier: string; connections?: PlexWay[] }

/** Far more than a server has. They end up in the header of a page, so the answer isn't taken for whatever size it is. */
const MOST = 20;
const LONGEST = 300;
const FRESH = 5 * 60_000;
/** After it went wrong, so nobody waits for plex.tv again and again. */
const AGAIN = 60_000;

let last: { of: string; until: number; ways: Promise<PlexWays | null> } | undefined;

/** Without ways, plex.tv doesn't list this server. `old` is what came last, because plex.tv doesn't answer. Null when nothing came yet. */
export interface PlexWays { ways: PlexWay[]; old: boolean }
export function plexWays(now = Date.now()): Promise<PlexWays | null> {
	const c = connection('plex');
	const id = getSetting('plex_machine');
	const of = JSON.stringify([c, id]);
	if (!c || !id) return Promise.resolve({ ways: [], old: false });
	if (last?.of === of && now < last.until) return last.ways;
	const mine = { of, until: now + FRESH, ways: ask() };
	last = mine;
	return mine.ways;

	async function ask() {
		try {
			const all = await getJson<Device[]>(plexTv('/api/v2/resources', { includeHttps: '1', includeRelay: '1', includeIPv6: '1' }), plexHeaders(c!.key), 5000);
			const listed = (all.find((d) => d.clientIdentifier === id)?.connections ?? []).filter((c) => typeof c.uri === 'string' && c.uri.length <= LONGEST);
			// The few that aren't inside the house first, so a long list doesn't push them out.
			const ways = [...listed.filter((c) => !c.local), ...listed.filter((c) => c.local)].slice(0, MOST).map(({ uri, local, relay }) => ({ uri, local, relay }));
			const text = JSON.stringify({ id, ways });
			if (getSetting('plex_ways') !== text) setSetting('plex_ways', text);
			return { ways, old: false };
		} catch {
			mine.until = now + AGAIN;
			const kept = JSON.parse(getSetting('plex_ways') || 'null') as { id: string; ways: PlexWay[] } | null;
			return kept?.id === id ? { ways: kept.ways, old: true } : null;
		}
	}
}
