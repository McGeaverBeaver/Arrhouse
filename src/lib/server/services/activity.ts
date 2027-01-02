import type { Capacity, Download, LeavingSoon, Line, Problem, Right, SessionUser, Step, Watching } from '#lib/types.ts';
import { toCard } from '../cards.js';
import { about, gigabytes, plural } from '../text.js';
import { addFiles, ARRS, disks, drop, filesOf, isArr, lookAgain, queues, read, type Arr, type File, type Pick as Choice, type Queued, type Work } from './arr.js';
import { connection, SERVICES, mediaServer, type ServiceId } from './connections.js';
import { cameBack, clearHandled, handle, isHandled, refuseHandled, settle } from './handled.js';
import { ServiceError } from './http.js';
import { findByGuid, getItem, known, mediaReady, sectionsFor, type Item } from './media.js';
import { kindsOf, mayManage } from '#lib/rights.ts';
import { forgetCleanup, keepIt, keepOthers, leaving, type Goodbye, type Known } from './prunerrxt.js';
import { DOWNLOADER_IDS, DOWNLOADERS, isDownloader, SERVICE_OF, type DownloaderId } from './downloaders.js';
import { isAnothers, likely, plain, type Likely } from './release-names.js';
import { requestsFor, titleDetails, toTitle, type Kind } from './seerr.js';
import { minutes, type Queue, type Slot } from './slots.js';
import { forgetStreams, watching } from './streams.js';

/** What the services are doing right now, in words, and the few things an admin can do about it. */

const forgetQueues = () => [queues.sonarr, queues.radarr, ...DOWNLOADER_IDS.map((id) => DOWNLOADERS[id].queue)].forEach((s) => s.forget());
/** After somebody did something about a download. The disks and the rest didn't change because of it. */
export const forgetActivity = () => (forgetQueues(), (looked = 0));
/** After a connection changed. */
export function forgetServices() {
	forgetActivity();
	clearHandled();
	forgetStreams();
	[disks.sonarr, disks.radarr].forEach((s) => s.forget());
	forgetCleanup();
}

const LOW = 250e9;
const HOLD_MOST = 50;

// ---- Naming things.

/** One download. A season that comes as one download is one entry per episode in Sonarr's list. */
export interface Job { id: string; arr: Arr; all: Queued[]; first: Queued }

function jobs(arr: Arr, list: Queued[]): Job[] {
	const groups = new Map<string, Queued[]>();
	for (const q of list) {
		const key = q.downloadId || `one-${q.id}`;
		groups.set(key, [...(groups.get(key) ?? []), q]);
	}
	return [...groups.values()].map((all) => {
		const first = all.reduce((a, b) => (b.id < a.id ? b : a));
		return { id: `${arr}-${first.id}`, arr, all, first };
	});
}

/** The same download keeps this while it is listed, also when its rows change. */
const keyOf = ({ arr, first }: Job) => `${arr}-${first.downloadId || first.id}`;

export function nameOf({ first, all }: Job): string {
	const work = first.series ?? first.movie;
	if (!work) return first.title ?? 'Unknown download';
	const episodes = all.flatMap((q) => (q.episode ? [q.episode] : [])).sort((a, b) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber);
	if (!episodes.length) return work.title;
	const [a, z] = [episodes[0], episodes.at(-1)!];
	if (a.seasonNumber !== z.seasonNumber) return `${work.title}, ${plural(episodes.length, 'episode')}`;
	const season = a.seasonNumber ? `season ${a.seasonNumber}` : 'special';
	if (episodes.length === 1) return `${work.title}, ${season}, episode ${a.episodeNumber}`;
	return `${work.title}, ${season}, episodes ${a.episodeNumber} to ${z.episodeNumber}`;
}

type Look = Pick<Line, 'poster' | 'href'>;
const fromItem = (item: Item): Look => ({ poster: toCard(item).poster, href: `/title/${item.key}` });

/** Titles that Seerr couldn't tell anything about, and until when it isn't asked again. The page only misses a poster. */
const unknown = new Map<string, number>();
async function detailsOf(kind: Kind, id: number) {
	const key = `${kind}-${id}`;
	if ((unknown.get(key) ?? 0) > Date.now()) return null;
	return titleDetails(kind, id).catch(() => {
		if (unknown.size > 500) unknown.clear();
		unknown.set(key, Date.now() + 10 * 60_000);
		return null;
	});
}

/** The poster from the library, or from Seerr for a title that isn't here yet. */
async function lookOf(kind: Kind, ids: { tmdb?: number | null; tvdb?: number | null }, sections: string[]): Promise<Look> {
	const type = kind === 'tv' ? 'show' : 'movie';
	for (const guid of [ids.tmdb && `tmdb://${ids.tmdb}`, ids.tvdb && `tvdb://${ids.tvdb}`]) {
		const item = guid && findByGuid(type, guid, sections);
		if (item) return fromItem(item);
	}
	const known = ids.tmdb && connection('seerr') ? await detailsOf(kind, ids.tmdb) : null;
	return known ? { poster: toTitle(known, kind).poster, href: `/title/${kind}-${ids.tmdb}` } : { poster: '', href: '' };
}
async function lookOfJob({ arr, first }: Job, sections: string[]): Promise<Look> {
	const work = first.series ?? first.movie;
	return work ? lookOf(arr === 'sonarr' ? 'tv' : 'movie', { tmdb: work.tmdbId, tvdb: work.tvdbId }, sections) : { poster: '', href: '' };
}

/** Whose request this download answers, if anyone asked. */
function askedBy({ arr, first, all }: Job): { who: string; when: string } | null {
	const work = first.series ?? first.movie;
	if (!work?.tmdbId) return null;
	const r = requestsFor(arr === 'sonarr' ? 'tv' : 'movie', work.tmdbId).find((r) => r.type === 'movie' || !r.seasons?.length || r.seasons.some((s) => all.some((q) => q.episode?.seasonNumber === s.seasonNumber && (r.episodes?.includes(q.episode.episodeNumber) ?? true))));
	if (!r?.requestedBy.displayName) return null;
	const days = Math.floor((Date.now() - Date.parse(r.createdAt)) / 864e5);
	return { who: r.requestedBy.displayName, when: days < 1 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago` };
}

// ---- Problems.

type Trouble = 'failed' | 'waiting' | null;

export function troubleWith({ all }: Job): Trouble {
	const is = (test: (q: Queued) => boolean) => all.some(test);
	if (is((q) => q.status === 'failed' || q.trackedDownloadState === 'failed' || q.trackedDownloadState === 'failedPending')) return 'failed';
	const upset = (q: Queued) => q.trackedDownloadStatus === 'warning' || q.trackedDownloadStatus === 'error';
	if (is((q) => q.trackedDownloadState === 'importBlocked' || (upset(q) && (q.status === 'completed' || q.trackedDownloadState === 'importPending')))) return 'waiting';
	return is((q) => upset(q) || q.status === 'warning') ? 'failed' : null;
}

interface Reason {
	test: RegExp;
	/** {app} is Sonarr or Radarr, {kind} a show or a movie, {part} an episode or a movie. */
	words: string;
	/** It's about names, so what came is shown next to what was expected. */
	names?: true;
	/** The download itself is fine, so a different one wouldn't help. */
	fine?: true;
}
/** The first one that fits counts. Those whose message quotes a release name come first, because a name can hold any word. */
const REASONS: Reason[] = [
	{ test: /found in the grabbed release|unexpected considering/i, words: 'The files inside aren’t what this release should hold, so {app} won’t import them by itself.', names: true },
	{ test: /grab history|matched to \w+ by id|title mismatch/i, words: 'The name of this release doesn’t match the name of the {kind} in {app}, so {app} won’t import it by itself. Check that it’s the right one.', names: true },
	{ test: /multiple (series|movies)/i, words: 'The name fits more than one {kind}, so {app} can’t tell which one it is.', names: true },
	{ test: /not enough|free space|disk full/i, words: 'There isn’t enough space on the disk.', fine: true },
	{ test: /being unpacked/i, words: 'It’s still being unpacked. This usually sorts itself out.', fine: true },
	{ test: /if file is a sample/i, words: '{app} can’t tell whether this is the whole {part} or only a short sample.' },
	{ test: /sample/i, words: 'The download only had a short sample in it.' },
	{ test: /not an? ([a-z]+ ){0,2}upgrade|already exists/i, words: 'The copy you already have is just as good, or better.' },
	{ test: /already imported/i, words: 'This download was already imported once.' },
	{ test: /contains more episodes/i, words: 'The file you already have holds more episodes than this one, so {app} won’t replace it.' },
	{ test: /no files? (were )?found|no video files|no audio/i, words: 'There was nothing in the download that can be played.' },
	{ test: /executable|dangerous|rejected extension/i, words: 'The download has a file in it that isn’t safe.' },
	{ test: /password|encrypted/i, words: 'The copy is locked with a password.' },
	{ test: /tba title|not have a title/i, words: 'The episode is so new that its name isn’t known yet. {app} usually imports it by itself once it is.', fine: true },
	{ test: /multiple files|multi-part/i, words: 'It came in several pieces, and {app} can’t import those by itself.' },
	{ test: /unpack|repair|damaged|corrupt|aborted|cannot be completed|\bincomplete|par2|crc/i, words: 'The copy was damaged.' },
	{ test: /stalled|no connections/i, words: 'The download has stopped moving.' },
	{ test: /unable to (parse|identify|determine)|(unknown|invalid) (series|season|movie|episode)|doesn.t match|contains all episodes|partial season|extras are not/i, words: '{app} can’t tell from the name which {part} this is.', names: true },
	{ test: /permission|access to the path|denied/i, words: 'The library folder can’t be written to.', fine: true },
	{ test: /path.*(exist|access)|remote path|valid local path/i, words: 'The downloaded files can’t be found.', fine: true },
	// Sonarr says this along with what is wrong with each file, so it only counts alone.
	{ test: /expected in this release/i, words: 'Some episodes are missing from this release, or {app} couldn’t import them.', names: true }
];

const saidOf = ({ all }: Job) => [
	...new Map(all.flatMap((q) => [
		...(q.statusMessages ?? []).flatMap((m) => (m.messages?.length ? m.messages.map((text) => ({ file: m.title ?? '', text })) : [{ file: '', text: m.title ?? '' }])),
		{ file: '', text: q.errorMessage ?? '' }
	]).filter((m) => m.text).map((m) => [`${m.file} ${m.text}`, m])).values()
];

function whyOf(job: Job): Reason | undefined {
	const said = saidOf(job);
	return REASONS.find(({ test }) => said.some((m) => test.test(m.text)));
}

export function reasonOf(job: Job, trouble: Trouble): string {
	const show = job.arr === 'sonarr';
	const words = whyOf(job)?.words ?? saidOf(job)[0]?.text.slice(0, 200) ?? (trouble === 'waiting' ? '{app} didn’t import it by itself, and doesn’t say why.' : 'The download failed.');
	return words.replaceAll('{app}', SERVICES[job.arr].name).replaceAll('{kind}', show ? 'show' : 'movie').replaceAll('{part}', show ? 'episode' : 'movie');
}

/** What came and what should have come, for a problem with names or quality. */
function comparison(job: Job): Pick<Problem, 'got' | 'file' | 'expected'> {
	const { first, all } = job;
	const why = whyOf(job);
	const said = saidOf(job);
	const none = { got: '', file: '', expected: '' };
	const [, have, came] = said.map((m) => m.text.match(/existing quality: (.+?)\. new quality:? (.+?)\.?$/i)).find(Boolean) ?? [];
	if (have) return { ...none, got: came, expected: `Better than ${have}` };
	if (!why?.names) return none;
	const work = first.series ?? first.movie;
	const release = first.title ?? '';
	const files = [...new Set(said.filter((m) => m.file && !(release && (m.file.startsWith(release) || release.startsWith(m.file))) && why.test.test(m.text)).map((m) => m.file))];
	const episode = all.length === 1 && !/^tba$/i.test(first.episode?.title ?? '') ? first.episode?.title : '';
	return {
		// Without a title in Sonarr or Radarr, the release is already the name of the row.
		got: work ? release : '',
		file: files.length > 1 ? `${files[0]} and ${files.length - 1} more` : (files[0] ?? ''),
		expected: !work ? '' : first.movie && work.year ? `${work.title} (${work.year})` : `${nameOf(job)}${episode ? `: ${episode}` : ''}`
	};
}

/** Sonarr's and Radarr's words for a release that the site it came from says is this title, while its name says something else. */
const BY_ID = /grab history|matched to \w+ by id/i;
const HOUR = 36e5;
const looks = new Map<string, { until: number; answer: Promise<Likely | null> }>();

async function lookAt(job: Job, work: Work): Promise<Likely | null> {
	const { arr, first, all } = job;
	const episodes = all.flatMap(({ episode: e }) => (e ? [{ season: e.seasonNumber, episode: e.episodeNumber, title: e.title }] : []));
	if (arr === 'sonarr' && !episodes.length) return null;
	const by = (w: Work, name = first.title!) => likely(name, { titles: [w.title, w.originalTitle, ...(w.alternateTitles ?? []).map((t) => t.title)].filter((t) => t !== undefined), year: work.year, year2: work.secondaryYear, episodes });
	let whole = work;
	let found = by(work);
	if (!found && arr === 'sonarr') found = by((whole = await read<Work>(arr, `/series/${work.id}`)));
	if (!found) return null;
	// A file with a name of its own has to fit as well.
	const itself = plain(first.title!);
	const files = saidOf(job).map((m) => m.file).filter((f) => f && plain(f) !== itself && plain(f.replace(/\.\w{2,4}$/, '')) !== itself);
	if (files.some((f) => !by(whole, f))) return null;
	// A spin-off starts with the same name too. When something else is really called that, this isn't clear at all.
	const others = await read<Work[]>(arr, arr === 'sonarr' ? '/series/lookup' : '/movie/lookup', { term: found.name }, 15_000);
	const same = (o: Work) => (arr === 'sonarr' ? o.tvdbId === work.tvdbId : o.tmdbId === work.tmdbId);
	return others.some((o) => !same(o) && isAnothers(found, o.title, o.year)) ? null : found;
}

/** Whether a download that waits because of its name is most likely the right one. Nothing is imported because of it. */
async function falseAlarm(job: Job): Promise<Likely | null> {
	const work = job.first.series ?? job.first.movie;
	const said = saidOf(job);
	if (!work || !job.first.title || troubleWith(job) !== 'waiting' || !said.length || !said.every((m) => BY_ID.test(m.text))) return null;
	const key = JSON.stringify([job.arr, work.id, job.first.title, wanted(job), said.map((m) => m.file)]);
	let known = looks.get(key);
	if (!known || known.until < Date.now()) {
		if (looks.size > 200) looks.clear();
		const mine = { until: Date.now() + HOUR, answer: null as unknown as Promise<Likely | null> };
		mine.answer = lookAt(job, work).catch(() => ((mine.until = Date.now() + 60_000), null));
		looks.set(key, (known = mine));
	}
	// Looking it up goes over the internet. The page doesn't wait long, and has it the next time.
	return Promise.race([known.answer, new Promise<null>((done) => setTimeout(done, 2500, null))]);
}

const wanted = ({ arr, all }: Job) => [...new Set(all.map((q) => (arr === 'sonarr' ? q.episode?.id : q.movie?.id)).filter((n) => n !== undefined))];

// ---- Downloads.

function sizes(left: number, size: number): string {
	if (left <= 0 || left >= size) return gigabytes(size);
	const [done, all] = [gigabytes(size - left), gigabytes(size)];
	return done.slice(-2) === all.slice(-2) ? `${done.slice(0, -3)} of ${all}` : `${done} of ${all}`;
}
const words = (...parts: string[]) => parts.filter(Boolean).join(' · ');
const capital = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
const clamp = (n: number) => (Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0);

function slotNote(slot: Slot, place: number, stopped: boolean, who: string): string {
	const { size, left } = slot;
	const time = about(slot.minutes);
	const state = stopped || slot.state === 'paused' ? 'Paused' : slot.state === 'downloading' || place === 0 ? (time ? `${capital(time)} left` : 'Starting') : place === 1 ? 'Next up' : 'Waiting';
	return words(state, size > 0 ? sizes(left, size) : '', who);
}
function jobNote({ first, all }: Job, who: string): string {
	const size = all[0].size ?? 0;
	const left = first.sizeleft ?? 0;
	const time = about(minutes(first.timeleft));
	const state =
		first.status === 'paused' ? 'Paused'
		: first.status === 'delay' ? 'Waiting for a better copy'
		: first.status === 'downloadClientUnavailable' ? 'The download app isn’t answering'
		: size > 0 && left === 0 ? 'Downloaded. Almost ready'
		: first.status === 'queued' ? 'Waiting'
		: time ? `${capital(time)} left` : 'Downloading';
	return words(state, size > 0 ? sizes(left, size) : '', who);
}

// ---- The page.

/** A download as one of the download apps has it. `id` is the one that the page uses. */
interface Row { id: string; app: DownloaderId; slot: Slot; queue: Queue }

async function everything() {
	const [sonarr, radarr, ...answers] = await Promise.all([queues.sonarr.get(), queues.radarr.get(), ...DOWNLOADER_IDS.map((id) => DOWNLOADERS[id].queue.get())]);
	const apps = DOWNLOADER_IDS.map((id, i) => ({ id, queue: answers[i].value, error: answers[i].error }));
	const list = [...jobs('radarr', radarr.value ?? []), ...jobs('sonarr', sonarr.value ?? [])];
	const rows = apps.flatMap(({ id: app, queue }): Row[] => queue?.slots.map((slot) => ({ id: `${app}-${slot.id}`, app, slot, queue })) ?? []);
	await settle((key) => {
		const from = key.slice(0, key.indexOf('-'));
		if (isArr(from) ? { sonarr, radarr }[from].error : apps.find((a) => a.id === from)?.error) return null;
		return list.some((j) => keyOf(j) === key) || rows.some((r) => r.id === key);
	});
	return { sonarr, radarr, apps, rows, whole: list, list: list.filter((j) => !isHandled(keyOf(j))) };
}
type Everything = Awaited<ReturnType<typeof everything>>;

/** Downloads in the order they come in. Those of a download app come last, because only they can be reordered. */
function inOrder({ list, rows }: Everything): { row: Row | null; job: Job | null }[] {
	const theirs = rows.filter((r) => ![r.id, ...ARRS.map((arr) => `${arr}-${r.slot.download}`)].some(isHandled)).map((row) => ({ row, job: list.find((j) => j.first.downloadId === row.slot.download) ?? null }));
	const taken = new Set(theirs.map((s) => s.job));
	return [...list.filter((j) => !taken.has(j) && !troubleWith(j)).map((job) => ({ row: null, job })), ...theirs];
}
const inQueue = (all: Everything, job: Job) => all.rows.some((r) => r.slot.download === job.first.downloadId);
const problems = (all: Everything, list = all.list) => list.filter((j) => troubleWith(j) && !inQueue(all, j));

/** For a message: what is stuck now, what is there and goes on, and which of the two don't answer. */
export async function stuckNow(): Promise<{ jobs: { key: string; arr: Arr; title: string }[]; fine: string[]; silent: Arr[] }> {
	const all = await everything();
	const bad = problems(all, all.whole);
	return { fine: all.whole.filter((j) => !bad.includes(j)).map(keyOf), jobs: bad.map((j) => ({ key: keyOf(j), arr: j.arr, title: nameOf(j) })), silent: ARRS.filter((arr) => all[arr].error) };
}
const limitOf = (d: { totalSpace: number }) => (d.totalSpace ? Math.min(LOW, d.totalSpace / 10) : LOW);
/** The disks with little room, those that are just above that, those with enough, and how it is said. Nothing while one of them can't be read. */
export async function fullDisks(): Promise<{ low: string[]; near: string[]; fine: string[]; note: string } | null> {
	const found = await Promise.all(ARRS.map(async (arr) => ({ arr, ...(await disks[arr].get()) })));
	if (found.some((f) => f.error)) return null;
	const all = found.flatMap(({ arr, value }) => (value ?? []).map((d) => ({ key: `${arr} ${d.path}`, room: d.freeSpace / limitOf(d) })));
	return { low: all.filter((d) => d.room < 1).map((d) => d.key), near: all.filter((d) => d.room >= 1 && d.room < 1.1).map((d) => d.key), fine: all.filter((d) => d.room >= 1.1).map((d) => d.key), note: (await lowSpace())?.note ?? '' };
}

async function lowSpace(): Promise<{ title: string; note: string } | null> {
	const found = await Promise.all(ARRS.map(async (arr) => ({ arr, disks: (await disks[arr].get()).value ?? [] })));
	const low = found.flatMap(({ arr, disks }) => disks.filter((d) => d.freeSpace < limitOf(d)).map((d) => ({ what: arr === 'sonarr' ? 'Shows' : 'Movies', free: d.freeSpace })));
	if (!low.length) return null;
	// Movies and shows are often on the same disk, and then it is said once.
	const said = new Map<string, Set<string>>();
	for (const { what, free } of low) said.set(gigabytes(free), (said.get(gigabytes(free)) ?? new Set()).add(what));
	const lines = [...said].map(([free, what]) => (what.size > 1 ? `Movies and shows have ${free} left` : `${[...what][0]} have ${free} left`));
	return { title: 'Disk space is low', note: lines.join(' · ') };
}

function ago(date?: string | null): string {
	if (!date || !Number.isFinite(Date.parse(date))) return 'never watched';
	const days = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 864e5));
	const [n, unit] = days < 60 ? [days, 'day'] : days < 730 ? [Math.round(days / 30.4), 'month'] : [Math.round(days / 365), 'year'];
	return n === 0 ? 'last watched today' : `last watched ${plural(n, unit)} ago`;
}
const inDays = (days: number | null) => (days === null ? 'Leaves soon' : days < 1 ? 'Leaves today' : `Leaves in ${plural(days, 'day')}`);
function goodbyeNote(g: Goodbye): string {
	const when = g.held ? 'On hold in PrunerrXT' : inDays(g.daysRemaining);
	return words(when, g.known ? ago(g.known.lastWatched) : '', g.size ? gigabytes(g.size) : '');
}
const goodbyeName = (g: Goodbye) => (g.kind === 'episode' && g.episodeNumber !== undefined && !/episode|s\d+\s*e\d+/i.test(g.title) ? `${g.title}, season ${g.seasonNumber}, episode ${g.episodeNumber}` : g.title);

const asProblems = (list: Job[], sections: string[]) =>
	Promise.all(list.map(async (job): Promise<Problem> => {
		const trouble = troubleWith(job);
		const asked = askedBy(job);
		const alarm = await falseAlarm(job);
		return {
			id: job.id, title: nameOf(job), ...(await lookOfJob(job, sections)),
			note: words(trouble === 'waiting' ? 'Downloaded, but not in the library yet' : '', asked ? `Asked for by ${asked.who}, ${asked.when}` : ''),
			back: cameBack(keyOf(job)),
			reason: alarm ? `This looks like the right ${job.arr === 'sonarr' ? 'episode' : 'movie'}. The release just uses ${alarm.longer ? 'a longer' : 'another'} name for ${job.arr === 'sonarr' ? 'the show' : 'it'}.` : reasonOf(job, trouble),
			likely: alarm !== null, ...comparison(job), app: SERVICES[job.arr].name, said: saidOf(job).map((m) => (m.file ? `${m.file}: ${m.text}` : m.text)),
			waiting: trouble === 'waiting' && Boolean(job.first.downloadId), canRetry: wanted(job).length > 0 && !(trouble === 'waiting' && whyOf(job)?.fine)
		};
	}));

function asDownloads(all: Everything, sections: string[], only: (job: Job | null) => boolean = () => true) {
	const places: Record<string, number> = {};
	const placed = inOrder(all).map((r) => ({ ...r, at: r.row && r.row.slot.state !== 'paused' ? (places[r.row.app] = (places[r.row.app] ?? -1) + 1) : -1 }));
	return Promise.all(placed.filter(({ job }) => only(job)).map(async ({ row, job, at }): Promise<Download> => {
		const asked = job && askedBy(job);
		const who = asked ? `for ${asked.who}` : '';
		const size = job?.all[0].size ?? 0;
		return {
			id: row?.id ?? job!.id, title: job ? nameOf(job) : row!.slot.name,
			...(job ? await lookOfJob(job, sections) : { poster: '', href: '' }),
			note: words((job && cameBack(keyOf(job))) || (row ? cameBack(row.id) : ''), row ? slotNote(row.slot, at, row.queue.paused, who) : jobNote(job!, who)),
			percent: clamp(row ? row.slot.percent : size > 0 ? (1 - (job!.first.sizeleft ?? 0) / size) * 100 : 0),
			paused: row?.slot.state === 'paused',
			canPause: row !== null && !row.queue.paused,
			canMove: row !== null && row.slot !== row.queue.slots[0] && at !== 0,
			canRetry: job !== null && wanted(job).length > 0
		};
	}));
}

/** What is going on with one title, for its Manage panel. */
export async function activityOf(arr: Arr, work: number, sections: string[]): Promise<{ downloads: Download[]; problems: Problem[] }> {
	const all = await everything();
	const mine = (job: Job | null) => job?.arr === arr && (job.first.series ?? job.first.movie)?.id === work;
	const [downloads, troubles] = await Promise.all([asDownloads(all, sections, mine), asProblems(problems(all).filter(mine), sections)]);
	return { downloads, problems: troubles };
}

/** Also those that somebody just did something about, because they may come back. */
let stuck: Job[] = [];
let looked = 0;
/** How many problems with movies (Radarr) or shows (Sonarr) there were at the last look. It never waits for a service, so every page can ask. */
export function problemCount(whose: Arr[]): number {
	if (!whose.length) return 0;
	if (Date.now() - looked > 60_000) {
		looked = Date.now();
		void everything().then((all) => (stuck = problems(all, all.whole)));
	}
	// What somebody just did something about doesn't count anymore, without a new look.
	return stuck.filter((j) => whose.includes(j.arr) && !isHandled(keyOf(j))).length;
}

export interface Activity {
	connected: Record<'downloads' | 'control' | 'watching' | 'cleanup', boolean>;
	/** Services that didn't answer, in a sentence each. */
	errors: Record<'downloads' | 'watching' | 'cleanup', string[]>;
	space: { title: string; note: string } | null;
	problems: Problem[];
	speed: string;
	paused: boolean;
	downloads: Download[];
	watching: Watching[];
	capacity: Capacity | null;
	leaving: LeavingSoon[];
	moreLeaving: number;
}

const NOTHING: Activity = {
	connected: { downloads: false, control: false, watching: false, cleanup: false }, errors: { downloads: [], watching: [], cleanup: [] },
	space: null, problems: [], speed: '', paused: false, downloads: [], watching: [], capacity: null, leaving: [], moreLeaving: 0
};
const mineIn = (whose: Arr[]) => (job: Job | null) => job !== null && whose.includes(job.arr);

/** For someone who isn't an admin: only the downloads of their kind of titles. */
export async function queueFor(user: Pick<SessionUser, 'id' | 'email' | 'role'>, whose: Arr[]): Promise<Activity> {
	if (!whose.length) return NOTHING;
	const [all, { sections }] = await Promise.all([everything(), sectionsFor(user)]);
	const mine = mineIn(whose);
	const [troubles, downloads] = await Promise.all([asProblems(problems(all).filter(mine), sections), asDownloads(all, sections, mine)]);
	return {
		...NOTHING, problems: troubles, downloads,
		connected: { ...NOTHING.connected, downloads: whose.some((arr) => connection(arr)) },
		errors: { ...NOTHING.errors, downloads: whose.flatMap((arr) => (all[arr].error ? [`${SERVICES[arr].name} can’t be read. ${all[arr].error}`] : [])) }
	};
}

export async function activity(user: Pick<SessionUser, 'id' | 'email' | 'role'>): Promise<Activity> {
	const [all, watched, goodbyes, space, { sections }] = await Promise.all([everything(), watching(user), leaving.get(), lowSpace(), sectionsFor(user)]);
	const on = (id: ServiceId) => connection(id) !== null;
	const down = (id: ServiceId, error: string) => (error ? [`${SERVICES[id].name} can’t be read. ${error}`] : []);
	const running = all.apps.flatMap((a) => a.queue ?? []);
	const paused = running.length > 0 && running.every((q) => q.paused);
	const speed = running.reduce((sum, q) => sum + (q.paused ? 0 : q.speed), 0);

	const soon = (goodbyes.value ?? []).slice(0, HOLD_MOST);
	const itemOf = itemsOf(soon, sections);
	[stuck, looked] = [problems(all, all.whole), Date.now()];
	const [troubles, downloads] = await Promise.all([asProblems(problems(all), sections), asDownloads(all, sections)]);

	return {
		connected: { downloads: on('sonarr') || on('radarr') || all.apps.some((a) => on(SERVICE_OF[a.id])), control: running.length > 0, watching: mediaReady(), cleanup: on('prunerrxt') },
		errors: {
			downloads: [...down('sonarr', all.sonarr.error), ...down('radarr', all.radarr.error), ...all.apps.flatMap((a) => down(SERVICE_OF[a.id], a.error))],
			watching: down(mediaServer(), watched.error), cleanup: down('prunerrxt', goodbyes.error)
		},
		space, problems: troubles, downloads, paused,
		speed: speed >= 1e5 && !paused ? `${speed >= 1e6 ? Math.round(speed / 1e6) : (speed / 1e6).toFixed(1)} MB per second` : '',
		watching: watched.list, capacity: watched.capacity,
		leaving: await Promise.all(soon.map(async (g) => {
			const item = g.known && itemOf(g.known);
			const look = item ? fromItem(item) : g.known ? await lookOf(g.known.type === 'movie' ? 'movie' : 'tv', { tmdb: g.known.tmdbId, tvdb: g.known.tvdbId }, sections) : { poster: '', href: '' };
			return { id: g.id, title: goodbyeName(g), note: goodbyeNote(g), ...look };
		})),
		moreLeaving: Math.max(0, (goodbyes.value?.length ?? 0) - HOLD_MOST)
	};
}

/**
 * Finds the titles in the library that PrunerrXT means. Its number from Plex can be an old one, that another title has now.
 * The library is read once, however long the list is.
 */
function itemsOf(list: Goodbye[], sections: string[]): (k: Known) => Item | undefined {
	const [numbers, by] = [new Map<string, string[]>(), new Map<string, string>()];
	for (const { key, type, guids } of list.some((g) => g.known) ? known(sections) : []) {
		const all = guids.split(' ');
		numbers.set(`${type} ${key}`, all);
		for (const n of all) if (!by.has(`${type} ${n}`)) by.set(`${type} ${n}`, key);
	}
	return (k) => {
		const type = k.type === 'movie' ? 'movie' : 'show';
		const its = numbersOf(k);
		const has = numbers.get(`${type} ${k.plexId}`);
		const other = its.some((n) => has?.some((g) => g.startsWith(n.slice(0, 7)))) && !its.some((n) => has?.includes(n));
		const key = has && !other ? String(k.plexId) : its.map((n) => by.get(`${type} ${n}`)).find(Boolean);
		return key ? getItem(key, sections) : undefined;
	};
}
const numbersOf = (k: Known) => [...(k.tmdbId ? [`tmdb://${k.tmdbId}`] : []), ...(k.tvdbId && k.type !== 'movie' ? [`tvdb://${k.tvdbId}`] : [])];

/** Whether somebody has a row of what is about to leave. */
export const seesLeaving = (rights: readonly Right[]) => connection('prunerrxt') !== null && kindsOf(rights).length > 0;
let lastLeaving: Goodbye[] = [];
/** More than these doesn't fit in a row on Home. */
const ROW_MOST = 20;
/** Whole titles that are about to leave, the soonest first, only for whoever manages them. Or only this one title. A page doesn't wait long for it. */
export async function leavingFor(rights: readonly Right[], sections: string[], one?: Pick<Item, 'key' | 'guids'>) {
	if (!seesLeaving(rights)) return [];
	const answer = leaving.get().then(({ value }) => (lastLeaving = value ?? []));
	const list = await Promise.race([answer, new Promise<Goodbye[]>((r) => setTimeout(() => r(lastLeaving), 800))]);
	// The same title can be on it more than once. The one that leaves first counts.
	const seen = new Set<string>();
	const has = one?.guids.split(' ');
	const mine = list.filter((g) => g.kind !== 'episode' && !g.held && g.known && g.daysRemaining !== null && mayManage(rights, g.known.type === 'movie' ? 'movie' : 'tv')
		&& (!one || String(g.known.plexId) === one.key || numbersOf(g.known).some((n) => has!.includes(n))));
	const itemOf = itemsOf(mine, sections);
	const row = [];
	for (const g of mine) {
		const item = itemOf(g.known!);
		if (!item || seen.has(item.key) || (one && item.key !== one.key)) continue;
		seen.add(item.key);
		row.push({ key: item.key, title: item.title, poster: fromItem(item).poster, days: g.daysRemaining!, when: inDays(g.daysRemaining), line: goodbyeNote(g) });
		if (row.length === ROW_MOST) break;
	}
	return row;
}

// ---- What can be done. `whose` is what someone may touch, and an admin may touch everything. Every action looks the download up again first, so a page that was left open can't hit the wrong one.

export type Done = { message: string; log: string };
const GONE = 'That one isn’t on the list anymore.';

async function fresh() {
	forgetQueues();
	return everything();
}

export async function findJob(id: string, whose: Arr[]): Promise<Job> {
	const arr = id.split('-')[0];
	if (!isArr(arr) || !whose.includes(arr)) throw new ServiceError(GONE);
	queues[arr].forget();
	const answer = await queues[arr].get();
	if (answer.error) throw new ServiceError(answer.error);
	const job = jobs(arr, answer.value ?? []).find((j) => j.all.some((q) => `${arr}-${q.id}` === id));
	if (!job) throw new ServiceError(GONE);
	refuseHandled(keyOf(job));
	return job;
}

export async function setPaused(paused: boolean): Promise<Done> {
	const ids = DOWNLOADER_IDS.filter((id) => connection(SERVICE_OF[id]));
	if (!ids.length) throw new ServiceError('No download app is connected.');
	const done = await Promise.allSettled(ids.map((id) => DOWNLOADERS[id].pauseAll(paused)));
	const names = (status: 'fulfilled' | 'rejected') => ids.filter((_, i) => done[i].status === status).map((id) => SERVICES[SERVICE_OF[id]].name).join(' and ');
	const failed = done.find((d) => d.status === 'rejected');
	if (failed) {
		const worked = names('fulfilled');
		const why = `${names('rejected')} couldn’t be ${paused ? 'paused' : 'resumed'}. ${failed.reason instanceof ServiceError ? failed.reason.message : 'It answered in a way we did not expect.'}`;
		if (!worked) throw new ServiceError(why);
		return { message: `${worked} ${paused ? 'is paused' : 'is running again'}, but ${why}`, log: `${paused ? 'Paused' : 'Resumed'} all downloads in ${worked}` };
	}
	return paused ? { message: 'All downloads are paused.', log: 'Paused all downloads' } : { message: 'Downloads are running again.', log: 'Resumed all downloads' };
}

/** `whose` is null for an admin, who may also touch a download that belongs to no title. */
export async function changeDownload(id: string, what: Step, whose: Arr[] | null): Promise<Done> {
	const all = await fresh();
	const hit = inOrder(all).find(({ row, job }) => (row?.id ?? job!.id) === id && (!whose || mineIn(whose)(job)));
	if (!hit) throw new ServiceError(all.apps.find((a) => id.startsWith(`${a.id}-`))?.error || GONE);
	const { row, job } = hit;
	const name = job ? nameOf(job) : row!.slot.name;
	if (what === 'remove') {
		// Sonarr and Radarr take it out of the download app as well, and stop waiting for it.
		if (job) await takeAway(job);
		else await handle(id, 'remove', () => DOWNLOADERS[row!.app].removeOne(row!.slot.id));
		return { message: `${name} was removed.`, log: `Removed the download of ${name}` };
	}
	if (what === 'again') {
		if (!job) throw new ServiceError('It isn’t clear which title this is, so there is nothing to look for. Remove it instead.');
		return anotherCopy(job);
	}
	if (!row) throw new ServiceError('Only downloads in SABnzbd or NZBGet can be paused or moved.');
	const { slot, queue } = row;
	const app = DOWNLOADERS[row.app];
	if (what === 'up') {
		const above = queue.slots[queue.slots.indexOf(slot) - 1];
		if (above) await app.moveTo(slot.id, above.id);
		return { message: `${name} moved up.`, log: `Moved up the download of ${name}` };
	}
	await app.pauseOne(slot.id, what === 'pause');
	return what === 'pause' ? { message: `${name} is paused.`, log: `Paused the download of ${name}` } : { message: `${name} is running again.`, log: `Resumed the download of ${name}` };
}

const takeAway = (job: Job) => handle(keyOf(job), 'remove', () => drop(job.arr, job.first.id, false));

/** Takes this copy away for good and looks for a different one. */
async function anotherCopy(job: Job): Promise<Done> {
	const name = nameOf(job);
	const ids = wanted(job);
	if (!ids.length) throw new ServiceError('It isn’t clear which title this is, so there is nothing to look for. Remove it instead.');
	await handle(keyOf(job), 'again', () => drop(job.arr, job.first.id, true));
	try {
		await lookAgain(job.arr, ids);
	} catch (error) {
		if (!(error instanceof ServiceError)) throw error;
		// The old one is gone by now, and saying only that it failed would hide that.
		return { message: `The old copy of ${name} was removed, but the search for another one didn’t start. ${error.message}`, log: `Removed the download of ${name}. The search for another copy didn’t start` };
	}
	return { message: `Looking for another copy of ${name}.`, log: `Asked for another copy of ${name}` };
}

export async function fixProblem(id: string, what: 'again' | 'remove', whose: Arr[]): Promise<Done> {
	const job = await findJob(id, whose);
	if (what === 'again') return anotherCopy(job);
	const name = nameOf(job);
	await takeAway(job);
	return { message: `The download of ${name} was removed.`, log: `Removed the download of ${name}` };
}

/** Clears every failed download at once. What is downloaded and only waits to be added stays, because that is still good. */
export async function clearStuck(whose: Arr[]): Promise<Done> {
	const stuck = problems(await fresh()).filter((j) => mineIn(whose)(j) && troubleWith(j) === 'failed');
	if (!stuck.length) throw new ServiceError('Nothing is stuck anymore.');
	let [cleared, again] = [0, 0];
	let last: unknown;
	for (const job of stuck) {
		try {
			if (wanted(job).length) {
				await anotherCopy(job);
				again++;
			} else await takeAway(job);
			cleared++;
		} catch (error) {
			last = error;
		}
	}
	if (!cleared) throw last;
	const missed = stuck.length - cleared;
	return {
		message: `${plural(cleared, 'stuck download')} cleared.${again ? ` Looking for ${again === 1 ? 'another copy of one' : `other copies of ${again}`}.` : ''}${missed ? ` ${missed} could not be cleared.` : ''}`,
		log: `Cleared ${plural(cleared, 'stuck download')}`
	};
}

// ---- Adding a finished download by hand.

/** What each file is, as far as Sonarr or Radarr can tell. Work and episodes are empty where they can't. */
export async function filesIn(job: Job): Promise<Choice[]> {
	if (!job.first.downloadId) throw new ServiceError('There is nothing downloaded to import yet.');
	const files = (await filesOf(job.arr, job.first.downloadId)).filter((f) => f.path).sort((a, b) => (b.size ?? 0) - (a.size ?? 0));
	if (!files.length) throw new ServiceError('There was nothing in the download that can be played.');
	const known = wanted(job);
	const guess = (f: File): Choice =>
		job.arr === 'sonarr'
			? { file: f, work: f.series?.id ?? job.first.series?.id ?? 0, episodes: f.episodes?.length ? f.episodes.map((e) => e.id) : files.length === 1 && known.length === 1 ? known : [] }
			: { file: f, work: f.movie?.id ?? job.first.movie?.id ?? 0, episodes: [] };
	return (job.arr === 'radarr' ? files.slice(0, 1) : files).map(guess);
}

export async function importNow(id: string, whose: Arr[]): Promise<Done> {
	const job = await findJob(id, whose);
	// Finding the files can take a while, and the alert is gone from the start.
	return imported(job, async () => {
		const clear = (await filesIn(job)).filter((c) => c.work && (job.arr === 'radarr' || c.episodes.length));
		if (!clear.length) throw new ServiceError(`It isn’t clear which ${job.arr === 'sonarr' ? 'episode' : 'movie'} this is. Use “Pick the right ${job.arr === 'sonarr' ? 'show' : 'movie'}”.`);
		return clear;
	});
}
export const add = (job: Job, choices: Choice[]) => imported(job, async () => choices);

async function imported(job: Job, choose: () => Promise<Choice[]>): Promise<Done> {
	await handle(keyOf(job), 'import', async (importing) => {
		const command = await addFiles(job.arr, job.first.downloadId!, await choose());
		if (command) importing(command);
	});
	return { message: `${nameOf(job)} is being imported into the library.`, log: `Imported ${nameOf(job)} by hand` };
}

// ---- Cleanup.

export async function keepTitle(id: string, who: string): Promise<Done> {
	leaving.forget();
	const answer = await leaving.get();
	if (answer.error) throw new ServiceError(answer.error);
	const item = answer.value?.find((g) => g.id === id);
	if (!item) throw new ServiceError(GONE);
	await keepIt(item, who);
	try {
		if (item.kind !== 'episode') await keepOthers(item, who);
	} catch {
		throw new ServiceError(`${goodbyeName(item)} is kept, but PrunerrXT can have another copy of it on the list. Look again in a moment.`);
	} finally {
		forgetCleanup();
	}
	return { message: `${goodbyeName(item)} stays in the library.`, log: `Kept ${goodbyeName(item)} in the library` };
}
