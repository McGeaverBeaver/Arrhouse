import type { SessionUser } from '#lib/types.ts';
import { db } from './db.js';
import { forgetFailures, knownAs, mainLanguage, tasteOf, type Known, type Taste } from './languages.js';
import { askerFor, own, type Asker } from './requests.js';
import { getItem, mediaReady, newest, sectionsFor } from './services/media.js';
import { runOf } from './services/running.js';
import { isHere, isPassedOver, isUnclaimed, knowRuns, popularIn, resting, seerrReady, titlesLike, trending, type Title } from './services/seerr.js';
import { normalise } from './text.js';

/**
 * The two rows with something to ask for. "For you": titles like the ones somebody watched, which the server doesn't
 * have. "Popular right now": what everybody watches elsewhere. Both only have languages this person watches. It is worked
 * out in the background and kept in memory only, for each person apart. Nothing on the page says why a title is there.
 *
 * Both hold several rows' worth. "Show others" goes on to the next, so pressing it asks nobody anything.
 */

const SEEDS = 14;
/** With fewer of their own, the newest of the library fills in. */
const ENOUGH = 4;
const KEEP = 96;
/** About as many as a row on Home has. */
const ROW_FULL = 16;
/** Out of this many times as many good matches come the ones to show, so newest first doesn't mean anything goes. */
const BEST = 1.5;
const HOUR = 3_600_000;
/** A minute. Early after a start there may be nothing to go by yet. */
const SOON = 1 / 60;

/** Something worked out for each person, now and then. The last one goes on while a new one is made, or when that fails. */
function behindTheScenes<T>(work: (user: SessionUser, asker: Asker) => Promise<T>, hours: (value: T) => number, failed: string) {
	const kept = new Map<string, { until: number; value: Promise<T>; ready?: T }>();
	function again(user: SessionUser, asker: Asker) {
		const entry = { until: Date.now() + 6 * HOUR, ready: kept.get(user.id)?.ready, value: work(user, asker) };
		kept.set(user.id, entry);
		entry.value.then(
			(value) => {
				entry.ready = value;
				entry.until = Date.now() + hours(value) * HOUR;
			},
			(error) => {
				entry.until = Date.now() + HOUR / 12;
				console.error(failed, error instanceof Error ? error.message : error);
			}
		);
		return entry;
	}
	const current = (user: SessionUser) => {
		const entry = kept.get(user.id);
		return entry && entry.until > Date.now() ? entry : null;
	};
	return {
		isCurrent: (user: SessionUser) => current(user) !== null,
		async get(user: SessionUser, asker: Asker): Promise<T> {
			const entry = current(user) ?? again(user, asker);
			return entry.ready ?? entry.value;
		},
		clear: () => kept.clear()
	};
}

const tastes = behindTheScenes<Taste>(tasteOf, (t) => (!t.sure ? SOON : t.watched.length && t.whole ? 6 : 1), 'What somebody watches could not be updated:');
const lists = behindTheScenes(workOut, (list) => (!list.titles.length ? SOON : list.sure ? 6 : 1 / 12), 'Suggestions could not be updated:');

/** Without the history there is still the language of the library. */
const unknown = async (user: SessionUser): Promise<Taste> => ({ watched: [], languages: new Map([[(await mainLanguage((await sectionsFor(user)).sections).catch(() => '')) || 'en', 1]]), sure: false, whole: false });
const taste = (user: SessionUser, asker: Asker): Promise<Taste> => tastes.get(user, asker).catch(() => unknown(user));

async function workOut(user: SessionUser, asker: Asker): Promise<{ titles: Title[]; /** False when it had to do without knowing what they watch. */ sure: boolean }> {
	const { sections } = await sectionsFor(user);
	const { watched, languages, sure } = await taste(user, asker);
	const seeds: Known[] = [
		...watched.flatMap((w) => knownAs(getItem(w.key, sections))),
		// What they asked for says something too, and is all there is without a history.
		...own(asker).toSorted((a, b) => b.id - a.id).map((r) => ({ kind: r.type, id: r.media.tmdbId }))
	];
	if (seeds.length < ENOUGH) seeds.push(...[...newest('movie', sections, 5), ...newest('show', sections, 5)].flatMap(knownAs));
	const chosen = [...new Map(seeds.map((s) => [`${s.kind}-${s.id}`, s])).values()].filter((s) => !isPassedOver(s.kind, s.id)).slice(0, SEEDS);
	// The last list goes on until one of them is asked again.
	if (seeds.length && !chosen.length) throw new Error('No title had an answer lately.');
	const like = (some: Known[]) => Promise.allSettled(some.map((s) => titlesLike(s.kind, s.id)));
	const alike = await like(chosen.slice(0, 3));
	// Then the others would most likely fail too.
	if (alike.length && alike.every((l) => l.status === 'rejected')) throw alike[0].reason;
	alike.push(...(await like(chosen.slice(3))));

	// They may have watched it before it was taken off the server.
	const seen = new Set(watched.map((w) => normalise(w.title)));
	const scores = new Map<string, { t: Title; score: number }>();
	alike.forEach((l, i) => {
		if (l.status === 'rejected') return;
		l.value.forEach((t, rank) => {
			if (t.votes < 40 || t.rating < 6 || !t.date || !fits(t, languages) || isHere(t) || seen.has(normalise(t.title))) return;
			const key = `${t.kind}-${t.id}`;
			const one = scores.get(key) ?? { t, score: 0 };
			one.score += (1 - i / (SEEDS * 2)) * (1 - rank / 30);
			scores.set(key, one);
		});
	});
	const now = new Date().getFullYear();
	/** Something of this year counts double against something six years old. */
	const modern = (t: Title) => 1 / (1 + Math.max(0, now - Number(t.year)) / 6);
	const titles = [...scores.values()].sort((a, b) => b.score * modern(b.t) - a.score * modern(a.t)).slice(0, KEEP).map((s) => s.t);
	void knowRuns(showsIn(titles), 0);
	return { titles, sure };
}

/** Whether something is in a language that this person watches. */
export async function fitsThem(user: SessionUser, asker: Asker): Promise<(t: Title) => boolean> {
	const { languages } = await taste(user, asker);
	return (t) => fits(t, languages);
}
const fits = (t: Title, languages: Map<string, number>) => t.language === '' || languages.has(t.language);

/** How long Home waits for what isn't known about shows. Later it is. */
const PATIENCE = 4000;
export const showsIn = (titles: Title[]) => titles.filter((t) => t.kind === 'tv').map((t) => t.id);
/** Home suggests no show that is over, nor one that nobody could look up. The full pages have them all. */
async function goingOn(titles: Title[]): Promise<Title[]> {
	await knowRuns(showsIn(titles), PATIENCE);
	return titles.filter((t) => t.kind === 'movie' || runOf(t.id) === 'running' || runOf(t.id) === '');
}

// ---- Going through them.

export type RowId = 'forYou' | 'popular';
export interface Shown { titles: Title[]; /** Whether there are others to show. */ more: boolean }
const NONE: Shown = { titles: [], more: false };

/** How far each person went. After half a day the row begins at its best again. */
const turns = new Map<string, { turn: number; at: number }>();
const turnOf = (user: SessionUser, row: RowId) => {
	const t = turns.get(`${row} ${user.id}`);
	return t && Date.now() - t.at < 12 * HOUR ? t.turn : 0;
};
export const showOthers = (user: SessionUser, row: RowId) => void turns.set(`${row} ${user.id}`, { turn: turnOf(user, row) + 1, at: Date.now() });

/** How many go in each row, so that the last one isn't nearly empty. */
const evenly = (all: number, most: number) => Math.ceil(all / Math.max(1, Math.ceil(all / most)));

function choose(user: SessionUser, row: RowId, rows: Title[][]): Shown {
	return rows.length ? { titles: rows[turnOf(user, row) % rows.length], more: rows.length > 1 } : NONE;
}

/** Everything there is to suggest, best first. */
export const allForYou = async (user: SessionUser, asker: Asker): Promise<Title[]> =>
	!seerrReady() || !(asker.may.movie || asker.may.tv) ? [] : (await lists.get(user, asker).then((l) => l.titles, () => [])).filter((t) => asker.may[t.kind] && isUnclaimed(t));

/** The newest of the best matches, newest first. What the server got or somebody asked for in the meantime is left out. */
export async function forYou(user: SessionUser, asker: Asker, most: number): Promise<Shown> {
	const rows: Title[][] = [];
	let rest = await goingOn(await allForYou(user, asker));
	const size = evenly(rest.length, most);
	while (rest.length) {
		const row = rest.slice(0, size * BEST).sort((a, b) => b.date.localeCompare(a.date)).slice(0, size);
		rows.push(row);
		rest = rest.filter((t) => !row.includes(t));
	}
	return choose(user, 'forYou', rows);
}

/** A page with filters doesn't wait long for a history that hangs. */
function soonKnown(user: SessionUser, asker: Asker): Promise<Taste> {
	let timer: NodeJS.Timeout | undefined;
	const late = new Promise<null>((done) => (timer = setTimeout(done, PATIENCE, null)));
	return Promise.race([taste(user, asker), late]).then((t) => t ?? unknown(user)).finally(() => clearTimeout(timer));
}
/** The languages somebody watches, as TMDB writes them. */
export const spokenBy = async (user: SessionUser, asker: Asker): Promise<string[]> => [...(await soonKnown(user, asker)).languages.keys()].flatMap((l) => (l === 'zh' ? ['zh', 'cn'] : [l]));

/** What is popular in the languages this person watches, each as often as they watch it. */
export async function allPopular(user: SessionUser, asker: Asker): Promise<Title[]> {
	if (!seerrReady()) return [];
	const [all, { languages }] = await Promise.all([trending(), taste(user, asker)]);
	const [main] = languages.keys();
	const waiting = await Promise.all([...languages].map(async ([language, weight]) => {
		const list = all.filter((t) => (t.language || main) === language);
		// The world's list has little in most languages, so theirs has a list of its own.
		const own = list.length < ROW_FULL * 2 ? await popularIn(language).catch(() => []) : [];
		return { weight, given: 0, list: [...new Map([...list, ...own].map((t) => [`${t.kind}-${t.id}`, t])).values()] };
	}));
	const mixed: Title[] = [];
	const total = waiting.reduce((n, l) => n + l.weight, 0);
	while (mixed.length < KEEP) {
		const behind = (l: (typeof waiting)[number]) => (l.weight / total) * (mixed.length + 1) - l.given;
		const next = waiting.filter((l) => l.given < l.list.length).sort((a, b) => behind(b) - behind(a))[0];
		if (!next) break;
		mixed.push(next.list[next.given++]);
	}
	return mixed;
}
export async function popularNow(user: SessionUser, asker: Asker, most: number): Promise<Shown> {
	const mixed = await goingOn(await allPopular(user, asker));
	const size = evenly(mixed.length, most);
	return choose(user, 'popular', Array.from({ length: Math.ceil(mixed.length / size) || 0 }, (_, i) => mixed.slice(i * size, (i + 1) * size)));
}

/** Something changed about what there is to go by. */
export function forgetForYou() {
	forgetFailures();
	tastes.clear();
	lists.clear();
}

/** Has the row ready for everyone who was here lately. */
export async function prepareForYou() {
	if (!seerrReady() || !mediaReady()) return;
	const people = db.prepare('SELECT id, name, email, role FROM users WHERE last_seen > ?').all(Date.now() - 14 * 24 * HOUR) as unknown as SessionUser[];
	for (const user of people) {
		// The rest has its turn next time.
		if (resting('alike')) return;
		if (lists.isCurrent(user)) continue;
		const asker = await askerFor(user);
		if (asker.may.movie || asker.may.tv) await lists.get(user, asker).catch(() => {});
	}
}
