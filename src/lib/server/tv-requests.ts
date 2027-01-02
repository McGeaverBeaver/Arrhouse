import type { OnTvShow, SessionUser, TvCardRow, TvState } from '#lib/types.ts';
import { audit, db } from './db.js';
import { exact, text } from './form.js';
import { tell, tellThose } from './push.js';
import { askerFor } from './requests.js';
import { connection } from './services/connections.js';
import { ServiceError } from './services/http.js';
import { clock, recordings, type Recording } from './services/opendvr.js';
import { brings, cancelOne, guide, isPlanned, isShow, LONGEST, onTheList, onTv, recordOne, recordSeries, stopSeries, when } from './services/tv.js';
import type { Done } from './services/activity.js';
import { inTurn } from './turns.js';

/**
 * Recordings that somebody asks for, because recording is not theirs to do. They are kept here and not in Seerr, which
 * knows nothing of the TV guide. Whoever may record decides, and then it goes to OpenDVR the same way as their own.
 */

interface Row { id: number; user_id: string; who: string; title: string; series: string; channel: string; place: string; airing: number; ending: number; status: TvState; made: number; changed: number }
type Said = { ok: boolean; message: string };
const no = (message: string): Said => ({ ok: false, message });

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** So many can wait for one person. */
const MOST = 20;
/** Every new episode of a show has no time at which it is too late. */
const SERIES_WAITS = 30 * DAY;
/** How long after its end a recording may still be worked on. */
const WORKS = 6 * HOUR;
/** With no recordings at all, something may be wrong there, and nobody is told that theirs failed. */
const EMPTY = 7 * DAY;
/** How long the finished ones stay on the list, and here. */
const [LATELY, KEPT] = [14 * DAY, 180 * DAY];

const rows = (where: string, ...values: (string | number)[]) => db.prepare(`SELECT * FROM tv_requests WHERE ${where} ORDER BY id DESC`).all(...values) as unknown as Row[];
/** False when somebody else was first. */
const turn = (r: Row, to: TvState) => db.prepare('UPDATE tv_requests SET status = ?, changed = ? WHERE id = ? AND status = ?').run(to, Date.now(), r.id, r.status).changes > 0;
const isOver = (r: Row, now = Date.now()) => (r.airing ? r.ending * 1000 <= now : r.made + SERIES_WAITS <= now);
const waiting = () => rows("status = 'waiting'").filter((r) => !isOver(r));
export const waitingTv = () => (connection('opendvr') ? waiting().length : 0);

const lineOf = (r: Row) => (r.airing ? [when(r.airing * 1000), r.place].filter(Boolean).join(' · ') : 'Every new episode');
const sameShow = (r: Row, title: string, series: string) => isShow(r, title, series);
/** A show can start a little later than the guide said. Then it's the one that is on at the time that was asked for. */
const isIts = (r: Row) => (x: Recording) => x.channel === r.channel && (x.airing === r.airing || (x.airing < r.ending && x.airingEnd > r.airing && isShow(x, r.title, '')));
/** Those that go to OpenDVR right now. */
const going = new Set<number>();
/** Goes up with everything that is set to record or stopped. */
let changes = 0;
const isSame = (r: Row, title: string, series: string, channel: string, airing: number) => (airing ? r.airing === airing && r.channel === channel : !r.airing && sameShow(r, title, series));

/** Whoever may ask for shows may ask for recordings. */
export const mayAskTv = async (user: SessionUser) => connection('opendvr') !== null && user.kind !== 'local' && (await askerFor(user)).may.tv;

/** What is on TV, and what was asked for already. */
export async function searchTv(q: string): Promise<OnTvShow[]> {
	const shows = await onTv(q);
	const asked = waiting();
	const state = (title: string, series: string, channel = '', airing = 0) => (asked.some((r) => isSame(r, title, series, channel, airing)) ? 'Requested' : '');
	return shows.map((s) => ({ ...s, state: s.state || state(s.title, s.series), times: s.times.map((t) => ({ ...t, state: t.state || state(s.title, s.series, t.channel, t.airing) })) }));
}

/** From the form of one show: an airing, or every new episode when there is none. */
function read(data: FormData) {
	const [title, series, channel, airing] = [exact(data, 'title', LONGEST), exact(data, 'series', 100), text(data, 'channel'), Number(text(data, 'airing') || 0)];
	const ok = title.trim() !== '' && Number.isInteger(airing) && airing >= 0 && (airing ? /^[\w.-]{1,20}$/.test(channel) : channel === '');
	return ok ? { title, series, channel, airing } : null;
}

export async function askTv(user: SessionUser, data: FormData): Promise<Said> {
	const want = read(data);
	if (!want) return no('That didn’t work. Reload the page and try again.');
	if (!(await mayAskTv(user))) return no('You can’t ask for recordings.');
	const { series, channel, airing } = want;
	// What the page says is checked against the guide, because somebody else reads it.
	const hit = (await guide(want.title)).find((h) => h.program.end * 1000 > Date.now() && h.program.title === want.title && h.program.seriesId === series && (!airing || (h.channel === channel && h.program.start === airing)));
	if (!hit) return no('That isn’t in the TV guide anymore.');
	const title = hit.program.title;
	let list: Awaited<ReturnType<typeof onTheList>>;
	// Something can be set to record while the list is on its way.
	for (let tries = 0, before = -1; before !== changes && tries < 3; tries++) {
		before = changes;
		list = await onTheList();
	}
	const { planned, rules } = list!;
	// From here on nothing waits, so nobody comes in between.
	const open = waiting();
	if (open.some((r) => isSame(r, title, series, channel, airing))) return no('Somebody already asked for that.');
	if (open.filter((r) => r.user_id === user.id).length >= MOST) return no('You have a lot of requests waiting. Please wait until some are answered.');
	if (airing ? isPlanned(planned, channel, airing) : rules.some((p) => brings(p, title, series))) return no('That will be recorded already.');
	const now = Date.now();
	db.prepare("DELETE FROM tv_requests WHERE changed < ? AND status != 'waiting'").run(now - KEPT);
	const { lastInsertRowid } = db.prepare("INSERT INTO tv_requests (user_id, who, title, series, channel, place, airing, ending, status, made, changed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?, ?)")
		.run(user.id, user.name, title, series, channel, airing ? hit.channelName || channel : '', airing, airing ? hit.program.end : 0, now, now);
	const [r] = rows('id = ?', Number(lastInsertRowid));
	void tellThose('tv', { kind: 'tv', title, body: airing ? `${user.name} asked to record it: ${lineOf(r)}.` : `${user.name} asked to record every new episode.`, url: '/requests' }, user.id).catch(() => {});
	return { ok: true, message: 'Requested. You’ll hear when it’s answered.' };
}

/** Records it right away, for whoever may. Somebody who asked for the same hears about it. */
export async function recordTv(user: SessionUser, data: FormData): Promise<Said> {
	const want = read(data);
	return want ? recordFor(user, want) : no('That didn’t work. Reload the page and try again.');
}
export function recordFor(user: SessionUser, want: { title: string; series: string; channel: string; airing: number }): Promise<Said> {
	return inTurn('tv requests', async () => {
		const done = await (want.airing ? recordOne(want.channel, want.airing) : recordSeries(want.title, want.series));
		changes++;
		audit(user.name, done.log);
		for (const r of waiting().filter((r) => isSame(r, want.title, want.series, want.channel, want.airing))) if (turn(r, 'approved')) hear(r, answer(r, done.message), user.id);
		return { ok: true, message: done.message };
	});
}

const approved = (r: Row) => (r.airing ? `It will be recorded: ${lineOf(r)}.` : 'Every new episode will be recorded.');
/** What they hear, from what OpenDVR made of it. */
const answer = (r: Row, message: string) => (message.startsWith('No tuner') ? 'It was approved, but no tuner is free then. It’s recorded if one frees up.' : approved(r));
function hear(r: Row, body: string, except = '') {
	if (r.user_id !== except) void tell(r.user_id, { kind: 'recordings', title: r.title, body, url: '/requests?show=mine' }).catch(() => {});
}

export async function decideTv(user: SessionUser, data: FormData): Promise<Said> {
	const [id, choice] = [Number(text(data, 'id')), text(data, 'choice')];
	const find = () => (Number.isInteger(id) ? rows("id = ? AND status = 'waiting'", id)[0] : undefined);
	const over = (r: Row) => {
		if (turn(r, 'late')) hear(r, 'Nobody answered your request in time.');
		return no('It’s over already, so it can’t be recorded anymore.');
	};
	const answered = no('Somebody already answered that one.');
	if (choice === 'decline') {
		// This needs nothing from OpenDVR, so it never waits for it.
		const r = find();
		if (!r || going.has(id)) return answered;
		if (isOver(r)) return over(r);
		if (!turn(r, 'declined')) return answered;
		audit(user.name, `Declined to record ${r.title} for ${r.who}`);
		hear(r, 'Your request to record it was declined.', user.id);
		return { ok: true, message: 'Declined.' };
	}
	if (choice !== 'approve') return no('That didn’t work. Reload the page and try again.');
	return inTurn('tv requests', async () => {
		const r = find();
		if (!r) return answered;
		if (isOver(r)) return over(r);
		going.add(id);
		try {
			let message: string;
			try {
				message = (await (r.airing ? recordOne(r.channel, r.airing) : recordSeries(r.title, r.series))).message;
			} catch (error) {
				if (!(error instanceof ServiceError)) throw error;
				// Somebody may have set it in OpenDVR itself.
				const there = r.airing ? null : await onTheList().catch(() => null);
				if (!there?.rules.some((p) => brings(p, r.title, r.series))) return no(error.message);
				message = approved(r);
			}
			changes++;
			if (!turn(r, 'approved')) return answered;
			audit(user.name, `Approved to record ${r.title} for ${r.who}`);
			hear(r, answer(r, message), user.id);
			return { ok: true, message };
		} finally {
			going.delete(id);
		}
	});
}

/** Cancels a recording or stops a series in Activity. Whoever asked for it hears about it. */
export async function stopTv(user: SessionUser, what: 'one' | 'series', id: string): Promise<Done> {
	let [done, its]: [Done | null, (r: Row) => boolean] = [null, () => false];
	if (what === 'one') {
		const { of, ...said } = await cancelOne(id);
		[done, its] = [said, (r) => r.airing > 0 && isIts(r)(of)];
	} else {
		const { of, ...said } = await stopSeries(id);
		[done, its] = [said, (r) => !r.airing && sameShow(r, of.title ?? '', String(of.seriesId ?? ''))];
	}
	changes++;
	for (const r of rows("status = 'approved'").filter(its)) if (turn(r, 'cancelled')) hear(r, r.airing ? 'It won’t be recorded after all.' : 'New episodes aren’t recorded anymore.', user.id);
	return done;
}

/** Only one's own, and only while it waits. */
export function takeBackTv(user: SessionUser, data: FormData): Said {
	if (going.has(Number(text(data, 'id')))) return no('That one is being answered right now.');
	const gone = db.prepare("DELETE FROM tv_requests WHERE id = ? AND user_id = ? AND status = 'waiting'").run(Number(text(data, 'id')) || 0, user.id).changes;
	return gone ? { ok: true, message: 'Cancelled.' } : no('That one doesn’t wait anymore.');
}

/** After the recordings were read: what came of those that were asked for. */
export function settleTv() {
	if (!connection('opendvr')) return;
	const now = Date.now();
	for (const r of rows("status = 'waiting'").filter((r) => isOver(r, now))) if (turn(r, 'late')) hear(r, 'Nobody answered your request in time.');
	const { list, at } = recordings();
	// Nothing is said while OpenDVR doesn't answer.
	if (!at) return;
	const made = (r: Row) => {
		const mine = list.filter(isIts(r));
		return mine.find((x) => x.status === 'ready') ?? mine.find((x) => x.status !== 'failed') ?? mine[0];
	};
	for (const r of rows("status = 'approved' AND airing > 0").filter((r) => r.ending * 1000 <= now)) {
		const found = made(r);
		const wait = list.length ? WORKS : EMPTY;
		if (found?.status === 'ready') turn(r, 'recorded') && hear(r, 'It was recorded.');
		else if (found?.status === 'failed' || (!found && r.ending * 1000 + wait < Math.min(now, at))) turn(r, 'failed') && hear(r, 'It wasn’t recorded.');
	}
	// It can still turn up later.
	for (const r of rows("status = 'failed' AND airing > 0 AND changed > ?", now - LATELY)) if (made(r)?.status === 'ready' && turn(r, 'recorded')) hear(r, 'It was recorded after all.');
}

const SAYS: Record<TvState, string> = { waiting: 'Waiting for approval', approved: 'Will be recorded', declined: 'Declined', recorded: 'Recorded', late: 'Not answered in time', failed: 'Wasn’t recorded', cancelled: 'Won’t be recorded' };

/** For the page with everybody's requests. Whoever may record sees all of them, and the others their own. */
export async function tvCards(user: SessionUser, decides: boolean): Promise<Record<'waiting' | 'active' | 'done' | 'mine', TvCardRow[]>> {
	if (!connection('opendvr')) return { waiting: [], active: [], done: [], mine: [] };
	const since = Date.now() - LATELY;
	const all = decides ? rows("status IN ('waiting', 'approved') OR changed > ?", since) : rows("user_id = ? AND (status IN ('waiting', 'approved') OR changed > ?)", user.id, since);
	const open = all.some((r) => r.status === 'approved' && r.airing) ? await Promise.race([onTheList().then((l) => l.planned, () => null), new Promise<null>((done) => setTimeout(done, 3000, null).unref())]) : null;
	const card = (r: Row): TvCardRow => {
		const late = r.status === 'waiting' && isOver(r);
		const plan = r.status === 'approved' && r.airing ? open?.find(isIts(r)) : undefined;
		const over = r.status === 'approved' && r.airing > 0 && r.ending * 1000 <= Date.now();
		// Somebody took it off the list in OpenDVR itself. Once it's on, it can have moved to what is being recorded.
		const off = r.status === 'approved' && open !== null && !plan && r.airing * 1000 > Date.now();
		const state = late ? 'late' : off ? 'cancelled' : r.status;
		return {
			id: r.id, title: r.title, line: lineOf(r), who: r.user_id === user.id ? 'you' : r.who, state,
			text: state !== r.status ? SAYS[state] : plan?.status === 'conflict' ? 'No tuner is free then' : plan?.status === 'recording' ? `Recording until ${clock(r.ending * 1000)}` : over ? 'Finishing up' : SAYS[r.status],
			canDecide: decides && r.status === 'waiting' && !late, canCancel: r.user_id === user.id && r.status === 'waiting' && !late
		};
	};
	const made = all.map((r) => ({ r, c: card(r) }));
	/** A series goes on, so once it is approved there is nothing to wait for. */
	const isDone = ({ r, c }: (typeof made)[number]) => !['waiting', 'approved'].includes(c.state) || (c.state === 'approved' && !r.airing);
	const lately = ({ r }: (typeof made)[number]) => r.changed > since;
	return {
		waiting: made.filter(({ c }) => c.canDecide).map(({ c }) => c),
		active: made.filter((m) => !m.c.canDecide && !isDone(m)).map(({ c }) => c),
		done: made.filter((m) => isDone(m) && lately(m)).slice(0, 12).map(({ c }) => c),
		mine: made.filter((m) => m.r.user_id === user.id && (!isDone(m) || lately(m))).map(({ c }) => c)
	};
}
