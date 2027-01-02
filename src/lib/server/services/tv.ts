import type { OnTvShow } from '#lib/types.ts';
import { runtime } from '../text.js';
import type { Done } from './activity.js';
import { connection } from './connections.js';
import { ServiceError } from './http.js';
import { askDvr, clock, complete, listDvr, readRecordings, refreshRecordings, type Recording } from './opendvr.js';

/**
 * Recording television, for admins. Deleting is one and the same request for a recording that waits and for
 * a finished one with its file, so everything here is looked up again right before, and only what hasn't
 * finished is ever passed on.
 */

export interface Pass { id: string; title?: string; seriesId?: string; channel?: string; newOnly?: boolean; paused?: boolean; kind?: string; days?: number[]; date?: string; timeOfDay?: string }
interface Program { start: number; end: number; title: string; episodeTitle?: string; episodeNumber?: string; synopsis?: string; seriesId?: string; new?: boolean }
export interface Hit { channel: string; channelName?: string; program: Program }
interface Channel { guideNumber: string; drm?: boolean }

export interface Airing { channel: string; airing: number; title: string; line: string; text: string; series: string; /** Already on the list. */ planned: boolean }
export interface Planned { id: string; title: string; line: string; now: boolean; warn: string; /** Empty when a series brings it. */ canCancel: boolean }
export interface Series { id: string; title: string; note: string }

function dvr(): [url: string, token: string] {
	const c = connection('opendvr');
	if (!c) throw new ServiceError('OpenDVR isn’t connected. Add it in Settings > Connections.');
	return [c.url, c.key];
}
const RECORDINGS = '/api/dvr/recordings';
const RULES = '/api/dvr/rules';
/** An id from a form becomes one part of the address, and can't lead anywhere else. */
function one(path: string, id: string): string {
	if (!id || /^\.+$/.test(id)) throw new ServiceError('That isn’t on the list anymore.');
	return `${path}/${encodeURIComponent(id)}`;
}

const upcoming = async () => readRecordings(...dvr(), 'upcoming');
const passes = async () => listDvr<Pass>(...dvr(), RULES);
/** The longest name of a show that can be asked for. */
export const LONGEST = 300;
/** What the guide has on something. An entry that isn't complete can't be shown or recorded, and the others still can. */
const lookUp = async (url: string, token: string, q: string) =>
	(await listDvr<Hit>(url, token, '/api/guide/search', { query: { q, limit: '100' }, timeout: 60_000 }))
		.filter((h) => h?.channel && typeof h.program?.title === 'string' && h.program.title.trim() !== '' && h.program.title.length <= LONGEST && h.program.start > 0 && h.program.end > 0)
		.map((h) => ({ ...h, channel: String(h.channel), program: { ...h.program, seriesId: String(h.program.seriesId ?? '') } }));
/** Channels that are locked by their maker can't be recorded. */
const locked = async () => new Set((await listDvr<Channel>(...dvr(), '/api/channels')).filter((c) => c.drm).map((c) => c.guideNumber));

/** "Tomorrow, 8:00 PM" */
export function when(at: number): string {
	const [then, today] = [new Date(at), new Date()];
	const days = Math.round((+new Date(then.getFullYear(), then.getMonth(), then.getDate()) - +new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 864e5);
	const day = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : then.toLocaleDateString('en-US', days < 7 ? { weekday: 'long' } : { weekday: 'short', month: 'short', day: 'numeric' });
	return `${day}, ${clock(at)}`;
}
const words = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ');
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export async function tvPlan(): Promise<{ planned: Planned[]; series: Series[] }> {
	const [list, rules] = await Promise.all([upcoming(), passes()]);
	const known = new Set(rules.map((r) => r.id));
	return {
		planned: list.map((r) => {
			const now = r.status === 'recording';
			return {
				id: r.id, title: r.title, now,
				line: words(now ? `Recording until ${clock(r.end * 1000)}` : when(r.airing * 1000), r.channelName || r.channel, r.episodeTitle),
				warn: r.status === 'conflict' ? 'No tuner is free then, so this will probably not be recorded.' : '',
				canCancel: !r.ruleId || !known.has(r.ruleId)
			};
		}),
		series: rules.filter((r) => !r.paused).map((r) => ({
			id: r.id, title: r.title || 'A series',
			note: words(r.kind === 'manual' ? [r.days?.map((d) => WEEK[d]).join(', ') || r.date, r.timeOfDay].filter(Boolean).join(' at ') : r.newOnly ? 'New episodes' : 'Every episode', r.channel ? `on ${r.channel}` : '')
		}))
	};
}

const lineOf = (channel: string, name: string | undefined, p: Program) => words(p.start * 1000 <= Date.now() ? `On now, until ${clock(p.end * 1000)}` : when(p.start * 1000), name || channel, runtime((p.end - p.start) * 1000), p.new && 'New', [p.episodeNumber, p.episodeTitle].filter(Boolean).join(' '));
const MOST = 40;
export async function findOnTv(q: string): Promise<{ list: Airing[]; more: boolean }> {
	// The first search of the day can make it fetch the guide.
	const [found, planned, closed] = await Promise.all([lookUp(...dvr(), q), upcoming(), locked()]);
	const wanted = q.toLowerCase();
	// It looks through the descriptions too, and those come after what is called that.
	// Two tuners can list the same airing.
	const once = new Map(found.filter((h) => !closed.has(h.channel)).map((h) => [`${h.channel} ${h.program.start}`, h]));
	const hits = [...once.values()].map((h) => ({ ...h, named: h.program.title.toLowerCase().includes(wanted) })).sort((a, b) => Number(b.named) - Number(a.named) || a.program.start - b.program.start);
	return {
		more: hits.length > MOST,
		list: hits.slice(0, MOST).map(({ channel, channelName, program: p }) => ({
			channel, airing: p.start, title: p.title, series: p.seriesId ?? '', text: p.synopsis ?? '',
			line: lineOf(channel, channelName, p),
			planned: planned.some((r) => r.channel === channel && r.airing === p.start)
		}))
	};
}

// ---- For the search page, where everyone looks.

/** The guide hardly changes within minutes, and many people can look for the same. */
const GOOD = 10 * 60_000;
const REST = 60_000;
/** The same for every word, and recording something always asks again. */
let closed: { until: number; of: string; value: ReturnType<typeof locked> } | null = null;
function lockedLately() {
	const of = dvr().join(' ');
	if (closed && closed.of === of && Date.now() < closed.until) return closed.value;
	const mine = (closed = { until: Date.now() + GOOD, of, value: locked() });
	mine.value.catch(() => void (closed === mine && (closed = null)));
	return mine.value;
}
const guides = new Map<string, { until: number; value: Promise<Hit[]> }>();
/** What can be recorded, and is called that. */
export function guide(q: string): Promise<Hit[]> {
	const [url, token] = dvr();
	const wanted = q.toLowerCase().split(/\s+/).filter(Boolean);
	const key = JSON.stringify([url, token, wanted]);
	const old = guides.get(key);
	if (old && Date.now() < old.until) return old.value;
	const value = Promise.all([lookUp(url, token, q), lockedLately()]).then(([found, closed]) => {
		const once = new Map(found.filter((h) => !closed.has(h.channel) && wanted.every((w) => h.program.title.toLowerCase().includes(w))).map((h) => [`${h.channel} ${h.program.start}`, h]));
		return [...once.values()].sort((a, b) => a.program.start - b.program.start);
	});
	const mine = { until: Date.now() + GOOD, value };
	guides.delete(key);
	guides.set(key, mine);
	if (guides.size > 100) guides.delete(guides.keys().next().value!);
	value.catch(() => void (mine.until = Date.now() + REST));
	return value;
}
/** What is on the list already. */
let lists: { until: number; of: string; value: Promise<{ planned: Recording[]; rules: Pass[] }> } | null = null;
export function onTheList() {
	const of = dvr().join(' ');
	if (lists && lists.of === of && Date.now() < lists.until) return lists.value;
	const value = Promise.all([upcoming(), passes()]).then(([planned, rules]) => ({ planned, rules }));
	value.catch(() => {});
	lists = { until: Date.now() + 30_000, of, value };
	return value;
}
export const isPlanned = (planned: Recording[], channel: string, airing: number) => planned.find((r) => r.channel === channel && r.airing === airing);

const SHOWS = 20;
const TIMES = 12;
const PLANNED = 'Will be recorded';
/** One line per show, with the times it is on. */
export async function onTv(q: string): Promise<OnTvShow[]> {
	const [hits, { planned, rules }] = await Promise.all([guide(q), onTheList()]);
	const shows = new Map<string, OnTvShow>();
	for (const { channel, channelName, program: p } of hits) {
		if (p.end * 1000 <= Date.now()) continue;
		const key = p.seriesId || p.title.toLowerCase();
		const show = shows.get(key) ?? { title: p.title, series: p.seriesId ?? '', state: rules.some((r) => brings(r, p.title, p.seriesId ?? '')) ? 'New episodes are recorded' : '', times: [] };
		shows.set(key, show);
		if (show.times.length < TIMES) show.times.push({ channel, airing: p.start, line: lineOf(channel, channelName, p), state: isPlanned(planned, channel, p.start) ? PLANNED : '' });
	}
	return [...shows.values()].slice(0, SHOWS);
}

export async function recordOne(channel: string, airing: number): Promise<Done> {
	if ((await locked()).has(channel)) throw new ServiceError('That channel is copy-protected, so it can’t be recorded.');
	const answer = await askDvr<Recording>(...dvr(), RECORDINGS, { method: 'POST', body: { channel, airing } });
	lists = null;
	if (!answer?.id) throw new ServiceError('OpenDVR didn’t say whether that worked. Look under Coming up.');
	const r = complete(answer);
	void refreshRecordings();
	// Being on the list doesn't mean that there is a tuner for it, and asking twice gives back the first one.
	const message = {
		scheduled: `${r.title} will be recorded.`,
		conflict: `No tuner is free then, so ${r.title} will probably not be recorded. It stays on the list in case one frees up.`,
		recording: `${r.title} is being recorded now.`,
		processing: `${r.title} was already recorded.`,
		ready: `${r.title} was already recorded.`,
		failed: `${r.title} could not be recorded.`
	}[r.status] ?? `${r.title} is on the list.`;
	return { message, log: `Set ${r.title} on ${r.channelName || r.channel || channel} to record` };
}

/** Two shows can have the same name, so that only counts where one of them has no number. */
export const isShow = (a: { title?: string; series?: string }, title: string, series: string) => (a.series && series ? a.series === series : a.title?.trim().toLowerCase() === title.trim().toLowerCase());
export const brings = (p: Pass, title: string, seriesId: string) => !p.paused && isShow({ title: p.title, series: p.seriesId && String(p.seriesId) }, title, seriesId);
export async function recordSeries(title: string, seriesId: string): Promise<Done> {
	if ((await passes()).some((p) => brings(p, title, seriesId))) throw new ServiceError(`New episodes of ${title} are already recorded.`);
	await askDvr(...dvr(), RULES, { method: 'POST', body: { title, newOnly: true, keep: 0, ...(seriesId && { seriesId }) } });
	lists = null;
	return { message: `Every new episode of ${title} will be recorded.`, log: `Set every new episode of ${title} to record` };
}

export async function cancelOne(id: string): Promise<Done & { of: Recording }> {
	const path = one(RECORDINGS, id);
	const gone = 'That one isn’t waiting or recording anymore, so there is nothing to cancel.';
	const rules = await passes();
	// The last thing before deleting, because it may have finished since the page was opened.
	const found = await askDvr<Recording>(...dvr(), path).catch((error) => {
		throw error instanceof ServiceError && error.status === 404 ? new ServiceError(gone, 404) : error;
	});
	if (found?.id !== id || !['scheduled', 'conflict', 'recording'].includes(found.status)) throw new ServiceError(gone);
	const r = complete(found);
	// Its series would put it straight back on the list.
	if (r.ruleId && rules.some((p) => p.id === r.ruleId)) throw new ServiceError(`${r.title} is recorded as a series. Stop the series instead.`);
	// It could finish while we ask, and then its file would be deleted.
	if (r.end * 1000 - Date.now() < 60_000) throw new ServiceError(`${r.title} is almost done, so it was left to finish.`);
	await askDvr(...dvr(), path, { method: 'DELETE' });
	lists = null;
	void refreshRecordings();
	return r.status === 'recording'
		? { message: `${r.title} stopped recording, and what was recorded so far is gone.`, log: `Stopped recording ${r.title}`, of: r }
		: { message: `${r.title} won’t be recorded.`, log: `Cancelled the recording of ${r.title}`, of: r };
}

export async function stopSeries(id: string): Promise<Done & { of: Pass }> {
	const p = (await passes()).find((x) => x.id === id);
	if (!p) throw new ServiceError('That series isn’t on the list anymore.');
	await askDvr(...dvr(), one(RULES, id), { method: 'DELETE' });
	lists = null;
	void refreshRecordings();
	const title = p.title || 'That series';
	return { message: `${title} isn’t recorded anymore. What was already recorded stays.`, log: `Stopped recording the series ${title}`, of: p };
}
