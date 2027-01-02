import type { LastPlays, SessionUser, Top, Lately } from '#lib/types.ts';
import { toCard } from './cards.js';
import { db } from './db.js';
import { disks, type Arr } from './services/arr.js';
import { connection, mediaServer } from './services/connections.js';
import { historyReady, lastPlays, watching } from './services/history.js';
import { filled, libraryOn } from './services/library.js';
import { getItem, known, sectionsFor } from './services/media.js';
import { recent, type Answer } from './services/recent.js';
import { titleMark } from './services/tautulli.js';
import { dayOf, gigabytes, normalise, plural } from './text.js';

/** A few numbers about the house. For the details there are Tautulli, Sonarr and Radarr. */

const DAY = 86_400_000;
const KINDS = { radarr: 'Movies', sonarr: 'TV shows' } as const;
const ARRS = ['radarr', 'sonarr'] as const satisfies readonly Arr[];

// ---- Storage.

interface Disk { paths: string[]; /** Each folder with the app it is in. Two apps can each have another disk under the same path. */ keys: string[]; of: Arr[]; free: number; total: number }

/** Sonarr and Radarr often look at the same disk. They read it at different moments, so a very small difference doesn't count. */
async function read(): Promise<{ list: Disk[]; error: string }> {
	const list: Disk[] = [];
	let error = '';
	for (const id of ARRS) {
		const got = await disks[id].get();
		if (got.error) error = got.error;
		for (const d of got.value ?? []) {
			const same = list.find((l) => l.total === d.totalSpace && Math.abs(l.free - d.freeSpace) <= (l.total || l.free) / 1000);
			if (!same) list.push({ paths: [d.path], keys: [`${id} ${d.path}`], of: [id], free: d.freeSpace, total: d.totalSpace });
			else {
				same.paths = [...new Set([...same.paths, d.path])];
				same.keys.push(`${id} ${d.path}`);
				same.of = [...new Set([...same.of, id])];
			}
		}
	}
	return { list, error };
}

let saved = '';
/** Once a day. It is kept for each folder in each app, so it is still found when one of the apps doesn't answer. */
export async function saveStorage() {
	const today = dayOf(new Date());
	if (saved === today) return;
	const { list, error } = await read();
	for (const d of list) if (d.total) for (const key of d.keys) db.prepare('INSERT OR IGNORE INTO storage (day, disk, used) VALUES (?, ?, ?)').run(today, key, d.total - d.free);
	// 1.0.58 left the app out.
	db.exec("DELETE FROM storage WHERE disk NOT LIKE 'radarr %' AND disk NOT LIKE 'sonarr %'");
	db.prepare('DELETE FROM storage WHERE day < ?').run(dayOf(new Date(Date.now() - 400 * DAY)));
	if (!error && list.length) saved = today;
}

const [WEEK, LONGEST] = [7, 90];
/** How fast it fills up, from what was saved. */
function filling(d: Disk): { text: string; soon: boolean } {
	if (!d.total) return { text: '', soon: false };
	const first = db.prepare(`SELECT day, used FROM storage WHERE disk IN (${d.keys.map(() => '?').join(', ')}) AND day >= ? ORDER BY day LIMIT 1`).get(...d.keys, dayOf(new Date(Date.now() - LONGEST * DAY))) as { day: string; used: number } | undefined;
	const days = first ? Math.round((Date.parse(dayOf(new Date())) - Date.parse(first.day)) / DAY) : 0;
	if (!first || days < WEEK) return { text: 'How fast it fills up shows here after a week.', soon: false };
	const month = ((d.total - d.free - first.used) / days) * 30;
	if (Math.abs(month) < d.total / 1000) return { text: 'Hardly changing.', soon: false };
	if (month < 0) return { text: `About ${gigabytes(-month)} less each month.`, soon: false };
	const left = d.free / month;
	const full = left < 1 ? 'Full within a month.' : left < 23.5 ? `Full in about ${plural(Math.round(left), 'month')}.` : left < 60 ? `Full in about ${Math.round(left / 12)} years.` : '';
	return { text: `About ${gigabytes(month)} more each month. ${full}`.trim(), soon: left < 3 };
}

async function storage() {
	const { list, error } = await read();
	const sizes = await Promise.all((['movie', 'tv'] as const).map(async (kind) => (await filled(kind).catch(() => [])).reduce((sum, t) => sum + t.size, 0)));
	return {
		error,
		disks: list.map((d) => {
			const used = d.total - d.free;
			const share = (n: number) => Math.max(0, Math.min(100, (n / d.total) * 100));
			// Which title is on which disk isn't known, so only one disk can be divided.
			const parts = d.total && list.length === 1 && sizes[0] + sizes[1] <= used ? [{ name: 'Movies', size: sizes[0] }, { name: 'TV shows', size: sizes[1] }, { name: 'Other', size: used - sizes[0] - sizes[1] }] : [{ name: 'Used', size: used }];
			return {
				name: list.length > 1 ? `${d.of.map((id) => KINDS[id]).join(' and ')} · ${d.paths[0]}` : '',
				free: d.free > 0 ? gigabytes(d.free) : '0 GB', total: d.total ? gigabytes(d.total) : '', left: d.total ? Math.round(share(d.free)) : 100,
				parts: d.total ? parts.filter((p) => p.size > 0).map((p) => ({ name: p.name, size: gigabytes(p.size), share: share(p.size) })) : [],
				...filling(d)
			};
		})
	};
}

// ---- What was watched.

/** Tautulli goes through everything it has for some of this, so it is only asked while someone looks, and then rarely. */
const caches = { watching: recent(watching, () => 30 * 60), lastPlays: recent(lastPlays, () => 12 * 3600) };
let from = '';
function kept<K extends keyof typeof caches>(which: K) {
	const now = `${mediaServer()} ${connection(mediaServer())?.url} ${connection('tautulli')?.url}`;
	if (now !== from) for (const c of Object.values(caches)) c.forget();
	from = now;
	return caches[which].get() as ReturnType<(typeof caches)[K]['get']>;
}

type Someone = Pick<SessionUser, 'id' | 'email' | 'role'>;
export interface Shown { title: string; href: string; poster: string; note: string }
const card = (key: string, sections: string[], note: string): Shown | null => {
	const item = getItem(key, sections);
	return item ? { title: item.title, href: `/title/${encodeURIComponent(key)}`, poster: toCard(item).poster, note } : null;
};

const hour = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const day = (d: string, how: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { ...how, timeZone: 'UTC' });
const long = (seconds: number) => (seconds < 3600 ? `${Math.max(1, Math.round(seconds / 60))} min` : `${Math.round(seconds / 3600)} h`);

function shape(w: Lately, sections: string[], admin: boolean) {
	/** An admin also sees what isn't in the library anymore. Others only what they may see themselves. */
	const five = (list: Top[]) => list.flatMap((t) => card(t.key, sections, plural(t.plays, 'play')) ?? (admin && t.title ? { title: t.title, href: '', poster: '', note: plural(t.plays, 'play') } : [])).slice(0, 5);
	const sum = (list: { plays: number }[]) => list.reduce((n, d) => n + d.plays, 0);
	const most = Math.max(...w.hours);
	return {
		week: sum(w.days.slice(-7)), before: sum(w.days.slice(0, -7)),
		days: w.days.map((d, i) => ({ name: day(d.day, { weekday: 'long', month: 'long', day: 'numeric' }), tick: day(d.day, { weekday: 'narrow' }), value: d.plays, on: i >= w.days.length - 7 })),
		busiest: most ? hour(w.hours.indexOf(most)) : '',
		hours: w.hours.map((value, h) => ({ name: `${hour(h)} to ${hour((h + 1) % 24)}`, tick: h % 6 ? '' : hour(h), value, on: value === most })),
		people: w.people.map((p) => ({ name: p.name, time: long(p.seconds), share: (p.seconds / w.people[0].seconds) * 100 || 0 })),
		movies: five(w.movies), shows: five(w.shows),
		load: w.load && { ...w.load, at: w.load.at ? new Date(w.load.at).toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '' }
	};
}

// ---- Big titles that nobody watches.

const LONG = 182 * DAY;
const month = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

const named = (type: string, title: string, year: number | null) => `${type} ${normalise(title)} (${year})`;

async function cleanUp(last: LastPlays, sections: string[]) {
	const since = Date.now() - LONG;
	// With a shorter memory than that, everything would seem forgotten.
	if (last.from > since) return { ready: false, any: true, count: 0, size: '', list: [] };
	const on = libraryOn();
	const there = new Map<string, ReturnType<typeof known>>();
	const items = known(sections);
	for (const item of items) {
		const id = item.guids.match(item.type === 'movie' ? /(?:^| )tmdb:\/\/(\d+)/ : /(?:^| )tvdb:\/\/(\d+)/)?.[1];
		// Without a number, the name and the year have to do.
		const mark = id ? `${item.type} ${id}` : named(item.type, item.title, item.year);
		there.set(mark, [...(there.get(mark) ?? []), item]);
	}
	/** No title comes twice, because the page tells them apart by their address. */
	const listed = new Set<string>();
	const found: { key: string; size: number; at: number; out: string }[] = [];
	for (const kind of ['movie', 'tv'] as const) {
		const type = kind === 'movie' ? 'movie' : 'show';
		const titles = on[kind] ? await filled(kind) : [];
		// With two of the same name and year, nobody can tell which of them a copy without a number is.
		const same = new Map<string, number>();
		for (const t of titles) same.set(named(type, t.title, t.year), (same.get(named(type, t.title, t.year)) ?? 0) + 1);
		for (const t of titles) {
			const mark = named(type, t.title, t.year);
			// The same title can be in more than one library.
			const copies = [...((t.ids && there.get(`${type} ${t.ids}`)) || []), ...((t.year && same.get(mark) === 1 && there.get(mark)) || [])];
			if (!copies.length || listed.has(copies[0].key)) continue;
			const at = Math.max(...copies.map((c) => Math.max(last.keys.get(c.key) ?? 0, last.titles.get(titleMark(type, c.title, c.year)) ?? 0)));
			// Plex sometimes has the day a movie came out as the day it was added, so Radarr and Sonarr count too.
			if (at >= since || Math.max(t.added, ...copies.map((c) => c.added_at * 1000)) >= since) continue;
			listed.add(copies[0].key);
			found.push({ key: copies[0].key, size: t.size, at, out: t.out ? month(Date.parse(`${t.out}T12:00:00Z`)) : String(t.year || '') });
		}
	}
	found.sort((a, b) => b.size - a.size);
	return {
		ready: true, any: items.length > 0, count: found.length, size: gigabytes(found.reduce((sum, t) => sum + t.size, 0)),
		list: found.slice(0, 10).flatMap((t) => {
			const shown = card(t.key, sections, t.at ? `Last watched ${month(t.at)}` : 'Never watched');
			return shown ? { ...shown, out: t.out, size: gigabytes(t.size) } : [];
		})
	};
}

// ---- The page. Each part comes by itself, and one that fails leaves the others alone.

export function analytics(user: Someone) {
	const admin = user.role === 'admin';
	const [on, history] = [libraryOn(), historyReady()];
	const arrs = on.movie || on.tv;
	const sorry = 'This can’t be read right now.';
	const say = (error: string) => (error && !admin ? sorry : error);
	const sections = sectionsFor(user, true).then((s) => s.sections);
	const part = <T, V>(got: Promise<Answer<T>>, make: (value: T, sections: string[]) => V | Promise<V>): Promise<{ value: V | null; error: string }> =>
		got.then(async ({ value, error }) => (value === null ? { value: null, error: say(error) } : { value: await make(value, await sections), error: '' })).catch((error) => {
			console.error('A part of Analytics failed:', error instanceof Error ? error.message : error);
			return { value: null, error: sorry };
		});
	sections.catch(() => {});
	return {
		storage: arrs ? storage().then((s) => ({ ...s, error: say(s.error) })) : null,
		watching: history ? part(kept('watching'), (w, s) => shape(w, s, admin)) : null,
		cleanUp: arrs && history ? part(kept('lastPlays'), cleanUp) : null
	};
}
