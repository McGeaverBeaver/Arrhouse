import type { SessionUser } from '#lib/types.ts';
import { getSetting, setSetting } from '../db.js';
import { isServerOnly } from '../roles.js';
import { connection } from './connections.js';
import { getJson, join, request, ServiceError } from './http.js';
import { linkedTo } from './linked.js';
import { SIZES, studioNames, type Account, type Arrived, type Details, type Item, type Library, type Size } from './media.js';
import { plexHeaders, plexTv } from './plextv.js';

interface Tag { tag: string; role?: string; thumb?: string }
interface Meta {
	ratingKey: string;
	type: string;
	title: string;
	year?: number;
	summary?: string;
	thumb?: string;
	art?: string;
	addedAt?: number;
	duration?: number;
	childCount?: number;
	leafCount?: number;
	index?: number;
	parentIndex?: number;
	grandparentRatingKey?: string;
	grandparentTitle?: string;
	/** Of a show, this is the network. */
	studio?: string;
	Genre?: Tag[];
	Role?: Tag[];
	/** What matched it. From an old agent it holds the only number there is. */
	guid?: string;
	Guid?: { id: string }[];
	Media?: { Part?: { file?: string; size?: number }[] }[];
}
interface Container {
	MediaContainer: { totalSize?: number; size?: number; machineIdentifier?: string; Metadata?: Meta[]; Directory?: { key: string; type: string; title: string }[] };
}
const PAGE = 500;

function plex<T = Container>(path: string, query: Record<string, string> = {}, timeout?: number): Promise<T> {
	const c = connection('plex');
	if (!c) throw new ServiceError('Plex is not connected.');
	return getJson<T>(join(c.url, path, query), { 'x-plex-token': c.key }, timeout);
}

// ---- The whole library, to copy.

let machineId = getSetting('plex_machine');

async function identify() {
	machineId = (await plex('/identity')).MediaContainer.machineIdentifier ?? '';
	setSetting('plex_machine', machineId);
}

async function all(section: string, query: Record<string, string>): Promise<Meta[]> {
	const items: Meta[] = [];
	for (;;) {
		const { MediaContainer: c } = await plex(
			`/library/sections/${encodeURIComponent(section)}/all`,
			{ ...query, 'X-Plex-Container-Start': String(items.length), 'X-Plex-Container-Size': String(PAGE) },
			60_000
		);
		const page = c.Metadata ?? [];
		items.push(...page);
		if (page.length === 0 || items.length >= (c.totalSize ?? items.length)) return items;
	}
}

export async function readLibrary(since: number): Promise<Library> {
	await identify();
	const sections = ((await plex('/library/sections')).MediaContainer.Directory ?? []).filter((s) => s.type === 'movie' || s.type === 'show');
	const items: Item[] = [];
	const episodes: Arrived[] = [];
	for (const s of sections) {
		for (const m of await all(s.key, { type: s.type === 'movie' ? '1' : '2', includeGuids: '1' }))
			items.push({
				key: m.ratingKey, section: s.key, type: m.type as Item['type'], title: m.title, year: m.year ?? null, summary: m.summary ?? '',
				genre: m.Genre?.[0]?.tag ?? '', genres: (m.Genre ?? []).map((g) => g.tag).join('|'), duration: m.duration ?? null, seasons: m.childCount ?? null, thumb: m.thumb ?? null, art: m.art ?? null,
				guids: guidsOf(m), added_at: m.addedAt ?? 0, studios: studioNames([m.studio]),
				...(s.type === 'movie' ? { files: (m.Media ?? []).flatMap((v) => v.Part ?? []).flatMap((p) => (p.file ? [{ path: p.file, size: p.size ?? 0 }] : [])) } : {})
			});
		if (s.type !== 'show') continue;
		const fresh = await all(s.key, { type: '4', sort: 'addedAt:desc', 'addedAt>>': String(Math.floor(since)) });
		episodes.push(...groupEpisodes(s.key, fresh, since));
	}
	return { items, episodes };
}

const OLD_AGENTS: Record<string, string> = { imdb: 'imdb', themoviedb: 'tmdb', thetvdb: 'tvdb' };
/**
 * "tmdb://123 imdb://tt123". What was matched before Plex had its own agent, and never since, has no list of numbers.
 * There the number is in the address: com.plexapp.agents.themoviedb://123?lang=en
 */
export function guidsOf(m: Pick<Meta, 'guid' | 'Guid'>): string {
	if (m.Guid?.length) return m.Guid.map((g) => g.id).join(' ');
	const [, agent, id] = m.guid?.match(/^com\.plexapp\.agents\.(imdb|themoviedb|thetvdb):\/\/((?:tt)?\d+)(?=[?/]|$)/) ?? [];
	return agent && id.startsWith('tt') === (agent === 'imdb') ? `${OLD_AGENTS[agent]}://${id}` : '';
}

/** One entry per show, however many episodes arrived. */
export function groupEpisodes(section: string, episodes: Pick<Meta, 'ratingKey' | 'grandparentRatingKey' | 'addedAt' | 'parentIndex' | 'index'>[], since: number): Arrived[] {
	const shows = new Map<string, Arrived>();
	for (const e of episodes) {
		if (!e.grandparentRatingKey || (e.addedAt ?? 0) < since) continue;
		const entry: Arrived = shows.get(e.grandparentRatingKey) ?? { show: e.grandparentRatingKey, section, count: 0, latest: 0, each: [], keys: new Map() };
		entry.count++;
		entry.each.push({ key: e.ratingKey, at: e.addedAt ?? 0 });
		entry.keys.set(`${e.parentIndex}x${e.index}`, e.ratingKey);
		entry.latest = Math.max(entry.latest, e.addedAt ?? 0);
		shows.set(e.grandparentRatingKey, entry);
	}
	return [...shows.values()];
}

// ---- Who may see which library.

interface Share { /** Their Plex account number. */ id: string; names: string[]; sections: string[] }
let shares: { at: number; list: Share[]; /** When plex.tv last really answered. */ good: number } | null = null;

export const unescape = (s: string) =>
	s.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (_, d, h, n) => {
		if (n) return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n.toLowerCase() as 'amp']!;
		const code = parseInt(d ?? h, d ? 10 : 16);
		return code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code);
	});
export const attributes = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], unescape(m[2])]));

export function parseShares(xml: string): Share[] {
	return [...xml.matchAll(/<SharedServer\b([^>]*)>([\s\S]*?)<\/SharedServer>/g)].map(([, head, body]) => {
		const a = attributes(head);
		return {
			id: a.userID ?? '',
			names: [a.email, a.username].filter(Boolean).map((n) => n.toLowerCase()),
			sections: [...body.matchAll(/<Section\b([^>]*)>/g)].map((m) => attributes(m[1])).filter((s) => s.shared === '1').map((s) => s.key)
		};
	});
}

/** How long the last answer of plex.tv still counts after a restart. */
const OLDEST = 7 * 86_400_000;
/** Kept over a restart, so people don't lose the library when plex.tv is down just then. */
function restoreShares() {
	const kept = getSetting('plex_shares');
	if (shares || !kept) return;
	const { url, good, list } = JSON.parse(kept) as { url: string; good: number; list: Share[] };
	if (url === connection('plex')?.url && Date.now() - good < OLDEST) shares = { at: 0, good, list };
}

let asking: Promise<void> | null = null;
/** Asks plex.tv once, however many pages wait for it. */
const askShares = () => (asking ??= (async () => {
	const c = connection('plex');
	if (!c) throw new ServiceError('Plex is not connected.');
	if (!machineId) await identify();
	const url = plexTv(`/api/servers/${encodeURIComponent(machineId)}/shared_servers`);
	const xml = await (await request(url, { 'x-plex-token': c.key, accept: 'application/xml' })).text();
	if (!/<MediaContainer\b/.test(xml)) throw new ServiceError('Plex answered in a way we did not expect.');
	shares = { at: Date.now(), good: Date.now(), list: parseShares(xml) };
	setSetting('plex_shares', JSON.stringify({ url: c.url, good: shares.good, list: shares.list }));
})().finally(() => (asking = null)));

async function loadShares(): Promise<Share[]> {
	restoreShares();
	if (shares && Date.now() - shares.at < 15 * 60_000) return shares.list;
	if (!connection('plex')) return [];
	try {
		await askShares();
	} catch (error) {
		console.error('Could not read who your Plex libraries are shared with:', error instanceof Error ? error.message : error);
		// Keep the last known answer. With none, nobody but admins sees anything.
		shares = { at: Date.now() - 14 * 60_000, good: shares?.good ?? 0, list: shares?.list ?? [] };
	}
	return shares!.list;
}

let failed: { at: number; error: unknown } = { at: 0, error: null };
let ownerOf: { key: string; id: string; names: string[] } | null = null;

/** Which server this is, whose it is and who it is shared with, no older than asked. Throws when plex.tv can't say. */
export async function sharing(maxAge: number): Promise<{ machine: string; owner: string; list: Share[] }> {
	const c = connection('plex');
	if (!c) throw new ServiceError('Plex is not connected.');
	// While plex.tv is down, not every page has to wait for it.
	if (maxAge && Date.now() - failed.at < 20_000) throw failed.error;
	try {
		return await freshSharing(c.key, maxAge);
	} catch (error) {
		failed = { at: Date.now(), error };
		throw error;
	}
}

async function freshSharing(key: string, maxAge: number) {
	if (ownerOf?.key !== key) {
		const { id, email, username } = await getJson<{ id?: number; email?: string; username?: string }>(plexTv('/api/v2/user'), plexHeaders(key));
		if (!id) throw new ServiceError('Plex did not say whose server this is.');
		ownerOf = { key, id: String(id), names: [email, username].filter((n) => n !== undefined).map((n) => n.toLowerCase()) };
	}
	restoreShares();
	if (!shares?.at || Date.now() - shares.good > maxAge) await askShares();
	return { machine: machineId, owner: ownerOf.id, list: shares!.list };
}

export function forget() {
	shares = null;
	failed.at = 0;
	machineId = '';
	setSetting('plex_machine', '');
	setSetting('plex_shares', '');
}

/** After someone was invited. The next look at who the server is shared with asks plex.tv. */
export const askAgain = () => void (shares && (shares.at = 0));

/** False while plex.tv never said who the server is shared with. Someone who isn't found then may well be there. */
export function known(): boolean {
	restoreShares();
	return (shares?.good ?? 0) > 0;
}

export const accountsThere = async (): Promise<Account[]> => (await loadShares()).map((s) => s.names[0]).filter(Boolean).sort().map((name) => ({ id: name, name }));

/** The libraries this person may see: only what Plex shares with them. */
export async function sectionsFor(user: Pick<SessionUser, 'id' | 'email'>): Promise<{ sections: string[] | 'all'; matched: boolean }> {
	const { own } = linkedTo(user.id);
	// The owner of the server isn't on its list, and has everything.
	if (own && own === getSetting('login_plex').split(' ')[1]) return { sections: 'all', matched: true };
	const share = await shareFor(user);
	return { sections: share?.sections ?? [], matched: share !== undefined };
}

/** What an admin picked, then the account they signed in to Plex with, then the address authentik gave. */
async function shareFor(user: Pick<SessionUser, 'id' | 'email'>): Promise<Share | undefined> {
	const { own, picked } = linkedTo(user.id);
	if (own && !picked) return (await loadShares()).find((s) => s.id === own);
	const name = (picked || (isServerOnly(user.id) ? '' : user.email)).toLowerCase();
	return name ? (await loadShares()).find((s) => s.names.includes(name)) : undefined;
}

/** The email and username of this person's Plex account, as plex.tv knows them. */
export const accountNames = async (user: Pick<SessionUser, 'id' | 'email'>): Promise<string[]> => (await shareFor(user))?.names ?? [];

/** The number of this person's Plex account. Empty when none matches. */
export async function accountNumber(user: Pick<SessionUser, 'id' | 'email'>): Promise<string> {
	const share = await shareFor(user);
	if (share) return share.id;
	const { own, picked } = linkedTo(user.id);
	if (picked) return '';
	if (own) return own;
	// The owner of the server isn't on its own list.
	const { owner } = await sharing(60 * 60_000);
	return user.email && ownerOf?.names.includes(user.email.toLowerCase()) ? owner : '';
}

// ---- One title.

export async function details(item: Item): Promise<Details> {
	const path = `/library/metadata/${encodeURIComponent(item.key)}`;
	const [meta, children] = await Promise.all([plex(path), item.type === 'show' ? plex(`${path}/children`) : null]);
	return {
		cast: (meta.MediaContainer.Metadata?.[0]?.Role ?? []).slice(0, 8).map((r) => ({ name: r.tag, role: r.role ?? '', photo: r.thumb ?? '' })),
		seasons: (children?.MediaContainer.Metadata ?? [])
			.filter((s) => s.type === 'season')
			.map((s) => ({ number: s.index ?? -1, name: s.index === 0 ? 'Specials' : s.title, episodes: s.leafCount ?? 0, url: playUrl(s.ratingKey) }))
	};
}

/** Every episode of a show that is on the server. */
export async function episodesOf(key: string): Promise<{ season: number; number: number }[]> {
	const { MediaContainer: c } = await plex(`/library/metadata/${encodeURIComponent(key)}/allLeaves`);
	return (c.Metadata ?? []).map((e) => ({ season: e.parentIndex ?? -1, number: e.index ?? -1 }));
}

export const playUrl = (key: string) =>
	`https://app.plex.tv/desktop/#!/server/${encodeURIComponent(machineId)}/details?key=${encodeURIComponent(`/library/metadata/${key}`)}`;

export function fetchImage(path: string, kind: Size): Promise<Response> {
	const c = connection('plex');
	if (!c) throw new ServiceError('Plex is not connected.');
	const [width, height] = SIZES[kind];
	return request(join(c.url, '/photo/:/transcode', { width: String(width), height: String(height), minSize: '1', upscale: '0', url: path }), { 'x-plex-token': c.key }, 15_000);
}
