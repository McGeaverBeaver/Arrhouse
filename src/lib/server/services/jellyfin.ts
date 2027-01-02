import type { SessionUser } from '#lib/types.ts';
import { atomically, db, getSetting, setSetting } from '../db.js';
import { connection } from './connections.js';
import { getJson, join, request, ServiceError } from './http.js';
import { linkedTo } from './linked.js';
import { SIZES, studioNames, viewOf, type Account, type Arrived, type Details, type Item, type Library, type Size } from './media.js';

/**
 * Jellyfin, from version 10.10. It has no service of its own on the internet like plex.tv, so all of this is asked
 * from the server itself, with an API key. That key may do anything, so it never leaves this app.
 */

/** Jellyfin counts time in these. */
export const TICKS = 10_000_000;

/** The one way to say who is asking that every version since 10.10 takes. */
export const asks = (token = '', device = 'arrhouse'): Record<string, string> => ({
	accept: 'application/json',
	authorization: `MediaBrowser Client="Arrhouse", Device="Arrhouse", DeviceId="${device}", Version="1"${token && `, Token="${encodeURIComponent(token)}"`}`
});

export interface UserData { LastPlayedDate?: string; PlayCount?: number; Played?: boolean; PlayedPercentage?: number }
export interface Meta {
	Id: string;
	Name: string;
	Type: string;
	ProductionYear?: number;
	Overview?: string;
	RunTimeTicks?: number;
	DateCreated?: string;
	Genres?: string[];
	/** Of a show, these are the networks. */
	Studios?: { Name?: string }[];
	ProviderIds?: Record<string, string | null> | null;
	Path?: string;
	ImageTags?: Record<string, string> | null;
	BackdropImageTags?: string[] | null;
	People?: { Name?: string; Role?: string; Type?: string; Id?: string; PrimaryImageTag?: string | null }[];
	SeriesId?: string;
	SeriesName?: string;
	SeasonId?: string;
	IndexNumber?: number | null;
	/** The last one, when one file has several episodes. */
	IndexNumberEnd?: number | null;
	ParentIndexNumber?: number | null;
	UserData?: UserData;
}
export interface List { Items?: Meta[]; TotalRecordCount?: number }
export interface Person { Id: string; Name: string; Policy?: { IsDisabled?: boolean; IsAdministrator?: boolean; EnableRemoteAccess?: boolean } }

export function api<T>(path: string, query: Record<string, string> = {}, timeout?: number): Promise<T> {
	const c = connection('jellyfin');
	if (!c) throw new ServiceError('Jellyfin is not connected.');
	return getJson<T>(join(c.url, path, query), asks(c.key), timeout);
}

const PAGE = 1000;
/** Everything that fits, however much it is. */
export async function every(query: Record<string, string>): Promise<Meta[]> {
	const items: Meta[] = [];
	for (;;) {
		const page = await api<List>('/Items', { recursive: 'true', sortBy: 'SortName', ...query, startIndex: String(items.length), limit: String(PAGE) }, 60_000);
		items.push(...(page.Items ?? []));
		if (!page.Items?.length || items.length >= (page.TotalRecordCount ?? 0)) return items;
	}
}

// ---- Connecting.

const OLDEST = [10, 10];

interface About { Id?: string; Version?: string; ServerName?: string; ProductName?: string; StartupWizardCompleted?: boolean }
const about = (url: string) => getJson<About>(join(url, '/System/Info/Public'), asks(), 8000);

export async function tryJellyfin(url: string, key: string): Promise<string> {
	const server = await about(url);
	if (!server.Id || !server.ProductName?.startsWith('Jellyfin')) throw new ServiceError('Something answered, but not Jellyfin. Check the address and port.');
	const [major = 0, minor = 0] = (server.Version ?? '').split('.').map(Number);
	if (major < OLDEST[0] || (major === OLDEST[0] && minor < OLDEST[1])) throw new ServiceError(`This is Jellyfin ${server.Version}. Update it to version ${OLDEST.join('.')} or later.`);
	if (server.StartupWizardCompleted === false) throw new ServiceError('Jellyfin itself isn’t set up yet. Open it and finish its first steps.');
	const folders = await getJson<Folder[]>(join(url, '/Library/VirtualFolders'), asks(key));
	const n = folders.filter(isVideo).length;
	return `Connected to ${server.ServerName || 'Jellyfin'}, version ${server.Version}. Found ${n} ${n === 1 ? 'library' : 'libraries'} with movies or shows.`;
}

/** Which server this is. Without a number that is known, it is asked. */
export async function machine(fresh = false): Promise<string> {
	const c = connection('jellyfin');
	if (!c) throw new ServiceError('Jellyfin is not connected.');
	const kept = getSetting('jellyfin_machine');
	if (kept && !fresh) return kept;
	const { Id } = await about(c.url);
	if (!Id) throw new ServiceError('Jellyfin did not say which server it is.');
	if (Id !== kept) setSetting('jellyfin_machine', Id);
	return Id;
}

// ---- The whole library, to copy.

interface Folder { Name: string; ItemId: string; CollectionType?: string | null }
/** A library for movies, for shows, or for both. The last kind has no type, or is called mixed. */
const isVideo = (f: Folder) => !f.CollectionType || ['movies', 'tvshows', 'mixed'].includes(f.CollectionType);

/** Every library, for giving someone a few of them. */
export const folders = async () => (await api<Folder[]>('/Library/VirtualFolders')).map((f) => ({ id: f.ItemId, name: f.Name }));

const SOURCES = [['Tmdb', 'tmdb'], ['Tvdb', 'tvdb'], ['Imdb', 'imdb']] as const;
/** The same way of writing them as Plex, so the rest of the app knows only one. */
const guidsOf = (m: Meta) => SOURCES.flatMap(([name, short]) => (m.ProviderIds?.[name] ? [`${short}://${m.ProviderIds[name]}`] : [])).join(' ');
const seconds = (date?: string) => Math.floor((Date.parse(date ?? '') || 0) / 1000);

function toItem(m: Meta, section: string): Item {
	const [poster, wide] = [m.ImageTags?.Primary, m.BackdropImageTags?.[0]];
	return {
		key: m.Id, section, type: m.Type === 'Movie' ? 'movie' : 'show', title: m.Name, year: m.ProductionYear ?? null, summary: m.Overview ?? '',
		genre: m.Genres?.[0] ?? '', genres: (m.Genres ?? []).join('|'), duration: m.Type === 'Movie' && m.RunTimeTicks ? Math.round(m.RunTimeTicks / (TICKS / 1000)) : null, seasons: null,
		thumb: poster ? `/Items/${m.Id}/Images/Primary?tag=${poster}` : null, art: wide ? `/Items/${m.Id}/Images/Backdrop?tag=${wide}` : null,
		guids: guidsOf(m), added_at: seconds(m.DateCreated), studios: studioNames((m.Studios ?? []).map((s) => s.Name)),
		...(m.Type === 'Movie' && m.Path ? { files: [{ path: m.Path, size: 0 }] } : {})
	};
}

export async function readLibrary(since: number): Promise<Library> {
	await machine(true);
	const folders = (await api<Folder[]>('/Library/VirtualFolders')).filter(isVideo);
	const items = new Map<string, Item>();
	for (const f of folders)
		for (const m of await every({ parentId: f.ItemId, includeItemTypes: 'Movie,Series', fields: 'ProviderIds,Overview,Genres,DateCreated,Studios,Path', enableUserData: 'false', collapseBoxSetItems: 'false' }))
			items.set(m.Id, toItem(m, f.ItemId));
	for (const season of await every({ includeItemTypes: 'Season', isMissing: 'false', enableUserData: 'false', enableImages: 'false' })) {
		const show = items.get(season.SeriesId ?? '');
		// Specials aren't a season to most people.
		if (show && season.IndexNumber !== 0) show.seasons = (show.seasons ?? 0) + 1;
	}
	return { items: [...items.values()], episodes: await arrivedSince(since, items) };
}

const newestEpisodes = async (query: Record<string, string>): Promise<Meta[]> =>
	(await api<List>('/Items', { recursive: 'true', includeItemTypes: 'Episode', isMissing: 'false', sortBy: 'DateCreated', sortOrder: 'Descending', fields: 'DateCreated', enableUserData: 'false', enableImages: 'false', limit: String(PAGE), ...query }, 60_000)).Items ?? [];

/** One entry per show. The newest come first, so it stops at the first one that is too old. */
async function arrivedSince(since: number, items: Map<string, Item>): Promise<Arrived[]> {
	const shows = new Map<string, Arrived>();
	for (let from = 0; ; from += PAGE) {
		const page = await newestEpisodes({ startIndex: String(from) });
		for (const e of page) {
			const at = seconds(e.DateCreated);
			if (at < since) return [...shows.values()];
			const section = items.get(e.SeriesId ?? '')?.section;
			if (!section) continue;
			const entry: Arrived = shows.get(e.SeriesId!) ?? { show: e.SeriesId!, section, count: 0, latest: 0, each: [], keys: new Map() };
			entry.count++;
			entry.each.push({ key: e.Id, at });
			for (const n of numbersOf(e)) entry.keys.set(`${e.ParentIndexNumber}x${n}`, e.Id);
			entry.latest = Math.max(entry.latest, at);
			shows.set(e.SeriesId!, entry);
		}
		if (page.length < PAGE) return [...shows.values()];
	}
}

// ---- Who may see what. Jellyfin decides that for each title: by library, by age rating, by tag, or by hand.

/** When Jellyfin last said what someone may see, and whether their account still works. */
interface View { at: number; good: number; on: boolean; /** When it last said which episodes. */ episodes?: number }
/** How long an answer counts, how old it may get while a new one is on its way, and how old when Jellyfin is down. */
const [FRESH, STALE, OLD] = [5 * 60_000, 15 * 60_000, 7 * 86_400_000];
/** And for single episodes, when only those can't be read. */
const EPISODES_FOR = 86_400_000;
let views: Map<string, View> | null = null;
const looking = new Map<string, Promise<void>>();

/** Kept over a restart, so people don't lose the library when Jellyfin is down just then. */
function allViews(): Map<string, View> {
	if (views) return views;
	const kept = JSON.parse(getSetting('jellyfin_sees') || '{}') as Record<string, Pick<View, 'good' | 'on' | 'episodes'>>;
	return (views = new Map(Object.entries(kept).map(([who, v]) => [who, { ...v, at: 0 }])));
}
function keepViews() {
	for (const [who, v] of allViews())
		if (Date.now() - v.good > OLD) {
			allViews().delete(who);
			db.prepare('DELETE FROM sees WHERE who = ?').run(who);
		}
	setSetting('jellyfin_sees', JSON.stringify(Object.fromEntries([...allViews()].map(([who, { good, on, episodes }]) => [who, { good, on, episodes }]))));
}

/** The account itself, or null when it is gone. */
export const personAt = (id: string): Promise<Person | null> =>
	api<Person>(`/Users/${encodeURIComponent(id)}`).catch((error) => {
		if (error instanceof ServiceError && error.status === 404) return null;
		throw error;
	});

/** Said once in the log, until it works again. */
let unread = false;
const unreadable = (error: unknown): null => {
	if (!unread) console.error('Could not read which episodes someone may see in Jellyfin, so “Ready to watch” is missing for them:', error instanceof Error ? error.message : error);
	unread = true;
	return null;
};

async function lookFor(who: string) {
	const before = views;
	const person = await personAt(who);
	const on = person !== null && person.Policy?.IsDisabled !== true;
	// This is the list Jellyfin would show them, so it follows every rule that was set there.
	const now = new Set(on ? (await every({ userId: who, includeItemTypes: 'Movie,Series', enableUserData: 'false', enableImages: 'false', collapseBoxSetItems: 'false' })).map((m) => m.Id) : []);
	// Single episodes can be kept from them too. One page of the newest is enough for what is on this week.
	const episodes = on ? await newestEpisodes({ userId: who }).then((list) => ((unread = false), list), unreadable) : [];
	for (const e of episodes ?? []) now.add(e.Id);
	// Another server was connected in the meantime.
	if (before !== views) return;
	const old = new Set((db.prepare('SELECT key FROM sees WHERE who = ?').all(who) as { key: string }[]).map((r) => r.key));
	const known = episodes ? Date.now() : (allViews().get(who)?.episodes ?? 0);
	// Without an answer the episodes that were known stay for a day. Of movies and shows only what Jellyfin just named.
	if (!episodes && Date.now() - known < EPISODES_FOR) for (const key of old) if (!db.prepare('SELECT 1 FROM items WHERE key = ?').get(key)) now.add(key);
	const [add, remove] = [db.prepare('INSERT INTO sees (who, key) VALUES (?, ?)'), db.prepare('DELETE FROM sees WHERE who = ? AND key = ?')];
	atomically(() => {
		for (const key of now) if (!old.has(key)) add.run(who, key);
		for (const key of old) if (!now.has(key)) remove.run(who, key);
	});
	allViews().set(who, { at: Date.now(), good: Date.now(), on, episodes: known });
	keepViews();
}

function look(who: string): Promise<void> {
	let work = looking.get(who);
	if (!work) {
		work = lookFor(who)
			.catch((error) => {
				console.error('Could not read what someone may see in Jellyfin:', error instanceof Error ? error.message : error);
				const v = allViews().get(who);
				// The last answer goes on for a while. Asked again in a minute, so not every page waits for it.
				if (v) v.at = Date.now() - STALE + 60_000;
			})
			.finally(() => looking.delete(who));
		looking.set(who, work);
	}
	return work;
}

const accountOf = (user: Pick<SessionUser, 'id'>) => {
	const { own, picked } = linkedTo(user.id);
	return picked || own;
};

export async function sectionsFor(user: Pick<SessionUser, 'id' | 'email'>, calm = false): Promise<{ sections: string[]; matched: boolean }> {
	const who = accountOf(user);
	if (!who || !connection('jellyfin')) return { sections: [], matched: false };
	const age = Date.now() - (allViews().get(who)?.at ?? 0);
	if (age > STALE) await look(who);
	else if (!calm && age > FRESH) void look(who);
	const v = allViews().get(who);
	// Without any answer yet, nobody can say that the account isn't there.
	return { sections: v?.on ? [viewOf(who)] : [], matched: v?.on ?? true };
}

/** Everyone on the server, no older than a few minutes. */
let people: { at: number; list: Promise<Person[]> } | null = null;
export function everyone(): Promise<Person[]> {
	if (people && Date.now() - people.at < FRESH) return people.list;
	const mine = { at: Date.now(), list: api<Person[]>('/Users') };
	mine.list.catch(() => people === mine && (people = null));
	return (people = mine).list;
}

/** After an account was made. */
export const lookAgain = () => void (people = null);

export const known = () => true;
export const accountsThere = async (): Promise<Account[]> =>
	(await everyone().catch(() => [])).map((p) => ({ id: p.Id, name: p.Policy?.IsDisabled ? `${p.Name} (turned off)` : p.Name })).sort((a, b) => a.name.localeCompare(b.name));
/** Names aren't used to find someone: anyone could have the same one somewhere else. */
export const accountNames = async (_: Pick<SessionUser, 'id' | 'email'>): Promise<string[]> => [];
export const accountNumber = async (user: Pick<SessionUser, 'id' | 'email'>): Promise<string> => accountOf(user);

export function forget() {
	views = new Map();
	people = null;
	db.exec('DELETE FROM sees');
	setSetting('jellyfin_sees', '');
	setSetting('jellyfin_machine', '');
}

// ---- One title.

/** A file can have more than one episode. */
export const numbersOf = (e: Meta): number[] => {
	const first = e.IndexNumber ?? -1;
	return Array.from({ length: Math.min(50, Math.max(1, (e.IndexNumberEnd ?? first) - first + 1)) }, (_, i) => first + i);
};
/** As the key, or as somebody would see them. */
const episodesIn = async (show: string, who = '') => (await api<List>(`/Shows/${encodeURIComponent(show)}/Episodes`, { ...(who ? { userId: who } : {}), isMissing: 'false', enableUserData: 'false', enableImages: 'false' }, 15_000)).Items ?? [];

export async function details(item: Item): Promise<Details> {
	const [meta, seasons, episodes] = await Promise.all([
		api<List>('/Items', { ids: item.key, fields: 'People', enableUserData: 'false' }),
		item.type === 'show' ? api<List>(`/Shows/${encodeURIComponent(item.key)}/Seasons`, { isMissing: 'false', enableUserData: 'false', enableImages: 'false' }) : null,
		item.type === 'show' ? episodesIn(item.key) : []
	]);
	const count = (s: Meta) => episodes.filter((e) => (e.SeasonId ? e.SeasonId === s.Id : e.ParentIndexNumber === s.IndexNumber)).reduce((n, e) => n + numbersOf(e).length, 0);
	return {
		cast: (meta.Items?.[0]?.People ?? []).filter((p) => p.Name && (p.Type === 'Actor' || p.Type === 'GuestStar')).map((p) => ({ name: p.Name!, role: p.Role ?? '', photo: p.Id && p.PrimaryImageTag ? `/Items/${encodeURIComponent(p.Id)}/Images/Primary?tag=${p.PrimaryImageTag}` : '' })),
		seasons: (seasons?.Items ?? []).map((s) => ({ number: s.IndexNumber ?? -1, name: s.Name, episodes: count(s), url: playUrl(s.Id) })).filter((s) => s.episodes > 0)
	};
}

export const episodesOf = async (key: string, who = ''): Promise<{ season: number; number: number }[]> =>
	(await episodesIn(key, who)).flatMap((e) => numbersOf(e).map((number) => ({ season: e.ParentIndexNumber ?? -1, number })));

/** Jellyfin's own page of a title. People may open it at another address than this app does. */
export const playUrl = (key: string) =>
	`${getSetting('jellyfin_public') || getSetting('url:jellyfin')}/web/#/details?${new URLSearchParams({ id: key, serverId: getSetting('jellyfin_machine') })}`;

export function fetchImage(path: string, kind: Size): Promise<Response> {
	const c = connection('jellyfin');
	if (!c) throw new ServiceError('Jellyfin is not connected.');
	const [width, height] = SIZES[kind];
	const [where, tag] = path.split('?tag=');
	return request(join(c.url, where, { tag, fillWidth: String(width), fillHeight: String(height), quality: '90', format: 'Jpg' }), asks(c.key), 15_000);
}
