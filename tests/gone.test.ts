import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor, wordsOf } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, resetShelf, resetWork, seerrState, shelf, startStandIns, work, type Persona } from './stand-ins.ts';

/** What happens to requests when the title is deleted, and when somebody cancels one that was approved. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let friend: Visitor;
const as = async (p: Persona) => {
	control.person = p;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
beforeAll(async () => {
	s = await startStandIns();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	for (const id of ['plex', 'seerr', 'sonarr', 'radarr', 'sabnzbd'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	friend = await as(PEOPLE.friend);
}, 60_000);
afterAll(async () => {
	await app?.stop();
	s?.close();
});
beforeEach(() => (resetSeerr(), resetShelf(), resetWork(), (seerrState.limited = []), (seerrState.checks = 0), void (control.down.sonarr = control.down.radarr = false)));

const act = async (key: string, body: object) => {
	const r = await owner.go(`/manage/title/${key}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
	return { status: r.status, message: JSON.parse(r.html).message as string };
};
type Made = (typeof seerrState.requests)[number];
/** A request the way Seerr has it, on a title that isn't there otherwise. */
function asked(type: 'movie' | 'tv', tmdbId: number, by: number, status: number, seasons: number[] = [], more: object = {}): Made {
	let media = seerrState.media.find((m) => m.tmdbId === tmdbId && m.mediaType === type);
	if (!media) seerrState.media.push((media = { id: seerrState.media.length + 1, tmdbId, mediaType: type, status: status === 1 ? 2 : 3, seasons: [], downloadStatus: [] }));
	Object.assign(media, more);
	for (const seasonNumber of seasons) if (!media.seasons.some((x) => x.seasonNumber === seasonNumber)) media.seasons.push({ seasonNumber, status: 3 });
	const at = new Date(Date.now() - 3_600_000).toISOString();
	const r = { id: seerrState.next++, status, type, is4k: false, createdAt: at, updatedAt: at, media, seasons: seasons.map((seasonNumber) => ({ seasonNumber, status })), requestedBy: seerrState.users.find((u) => u.id === by)! };
	seerrState.requests.push(r);
	return r;
}
/** Seerr is read again. */
const reload = () => owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
const left = () => seerrState.requests.map((r) => r.id);
const sent = () => shelf.asked.filter((a) => !a.includes(' looked ')).map((a) => a.trim());

it('makes a deleted show free to be asked for again', async () => {
	// The other person's season still waits for approval, and stays.
	const [mine, theirs, old] = [asked('tv', 9201, 2, 2, [3]), asked('tv', 9201, 3, 1, [4]), asked('tv', 9201, 2, 5, [1])];
	await reload();
	expect((await act('sonarr-12', { do: 'remove', id: 12, files: true })).status).toBe(200);
	expect(left()).toEqual([theirs.id, old.id]);
	expect(mine.media.seasons.find((x) => x.seasonNumber === 3)!.status).toBe(1);

	// With nobody waiting, Seerr forgets it as a whole, or its seasons would count as there until the night.
	resetShelf();
	resetSeerr();
	asked('tv', 9201, 2, 5, [1]);
	await reload();
	await act('sonarr-12', { do: 'remove', id: 12, files: true });
	expect(left()).toEqual([]);
	expect(seerrState.media.some((m) => m.tmdbId === 9201)).toBe(false);
});

it('only takes back what isn’t looked for anymore when the files stay', async () => {
	asked('tv', 9201, 2, 2, [3]);
	const old = asked('tv', 9201, 2, 5, [1]);
	await reload();
	await act('sonarr-12', { do: 'remove', id: 12, files: false });
	expect(left()).toEqual([old.id]);
	expect(seerrState.media.find((m) => m.tmdbId === 9201)!.status).toBe(4);
});

it('resets a movie and a season of which the files are deleted, and nothing else', async () => {
	const film = asked('movie', 9101, 2, 5, [], { status: 5 });
	const [one, both] = [asked('tv', 9201, 2, 2, [1]), asked('tv', 9201, 3, 2, [1, 2])];
	await reload();
	await act('radarr-31', { do: 'files' });
	expect(film.media.status).toBe(1);
	expect(wordsOf((await owner.go('/requests')).html)).toContain('Not in the library anymore');
	// One episode is not a season.
	await act('sonarr-12', { do: 'files', season: 1, episode: 101 });
	expect(left()).toContain(one.id);
	await act('sonarr-12', { do: 'many', episodes: [102], what: 'files' });
	expect(left()).toContain(one.id);
	await act('sonarr-12', { do: 'many', episodes: [101, 102, 103], what: 'files' });
	expect(left()).toEqual([film.id, both.id]);
});

it('still deletes when Seerr is away', async () => {
	control.down.seerr = true;
	try {
		expect((await act('sonarr-12', { do: 'remove', id: 12, files: true })).status).toBe(200);
	} finally {
		control.down.seerr = false;
	}
});

it('cancels an approved movie, and stops its download', async () => {
	Object.assign(shelf.movie, { tmdbId: 501, hasFile: false, movieFile: undefined });
	work.rows.radarr[0].movieId = 31;
	const r = asked('movie', 501, 2, 2);
	await reload();
	const page = (await friend.go('/title/movie-501')).html;
	expect(wordsOf(page)).toContain('Cancel request');
	// Somebody else has no button, and can't do it anyway.
	const family = await as(PEOPLE.family);
	expect(wordsOf((await family.go('/title/movie-501')).html)).not.toContain('Cancel request');
	expect((await family.post('/requests?/cancel', { id: String(r.id) })).status).toBe(400);
	expect(sent()).toEqual([]);

	expect((await friend.post('/requests?/cancel', { id: String(r.id) })).status).toBe(200);
	expect(sent()).toEqual(['radarr PUT /movie/editor {"movieIds":[31],"monitored":false}']);
	expect(work.rows.radarr.map((x) => x.id)).toEqual([2, 3]);
	expect(left()).toEqual([]);
	expect(wordsOf((await friend.go('/title/movie-501')).html)).toContain('Request');
	expect(wordsOf((await owner.go('/manage/changes')).html)).toContain('Cancelled their request for The Harp Maker');
});

it('keeps the request when it can’t be stopped', async () => {
	Object.assign(shelf.movie, { tmdbId: 501, hasFile: false, movieFile: undefined });
	const r = asked('movie', 501, 2, 2);
	await reload();
	control.down.radarr = true;
	expect((await friend.post('/requests?/cancel', { id: String(r.id) })).html).toContain('That didn’t work.');
	control.down.radarr = false;
	// It's on the disk, only not in the library yet.
	shelf.movie.hasFile = true;
	expect((await friend.post('/requests?/cancel', { id: String(r.id) })).html).toContain('already been downloaded');
	expect(left()).toEqual([r.id]);
	expect(sent()).toEqual([]);
});

it('stops only the seasons nobody else waits for', async () => {
	seerrState.media[0].seasons = [];
	const r = asked('tv', 9201, 2, 2, [2, 3], { tvdbId: 8201 });
	asked('tv', 9201, 3, 2, [2]);
	await reload();
	expect((await friend.post('/title/201?/cancel', { id: String(r.id) })).status).toBe(200);
	const change = JSON.parse(sent()[0].replace('sonarr PUT /series/12 ', '')) as { monitored: boolean; seasons: { seasonNumber: number; monitored: boolean }[] };
	expect(change.monitored).toBe(true);
	expect(change.seasons.filter((x) => !x.monitored).map((x) => x.seasonNumber)).not.toContain(2);
	// Those downloads are season 2.
	expect(work.rows.sonarr).toHaveLength(4);
	expect(left()).toHaveLength(1);
});

it('doesn’t give room back in a limit for what is partly here', async () => {
	seerrState.media[0].seasons = [];
	const r = asked('tv', 9201, 2, 2, [1, 2], { tvdbId: 8201 });
	await reload();
	seerrState.limited = [2];
	expect((await friend.post('/title/201?/cancel', { id: String(r.id) })).html).toContain('A part of it is already here');
	expect([left(), sent()]).toEqual([[r.id], []]);
	seerrState.limited = [];
	expect((await friend.post('/title/201?/cancel', { id: String(r.id) })).status).toBe(200);
	// Nothing that is there goes, and the downloads of season 2 end.
	expect(shelf.files).toHaveLength(3);
	expect(work.rows.sonarr.map((x) => x.id)).toEqual([5, 6]);
});

it('cancels what was left behind after its title was deleted', async () => {
	const r = asked('tv', 502, 2, 2, [1], { tvdbId: 4444, serviceId: 0, externalServiceId: 77 });
	await reload();
	// Nothing says that this is the Sonarr it was sent to.
	expect((await friend.post('/requests?/cancel', { id: String(r.id) })).html).toContain('looked after somewhere else');
	expect(left()).toEqual([r.id]);
	const other = asked('tv', 9201, 1, 5, [1], { tvdbId: 8201, serviceId: 0, externalServiceId: 12 });
	expect((await friend.post('/requests?/cancel', { id: String(r.id) })).status).toBe(200);
	expect([left(), sent()]).toEqual([[other.id], []]);
});

it('leaves a request alone when another Sonarr has it', async () => {
	const r = asked('tv', 9201, 2, 2, [1], { tvdbId: 8201, serviceId: 1, externalServiceId: 40 });
	await reload();
	expect((await act('201', { do: 'remove', id: 12, files: true })).status).toBe(200);
	expect(left()).toEqual([r.id]);
});

const film = () => Object.assign(shelf.movie, { tmdbId: 501, hasFile: false, movieFile: undefined });

it('keeps the request while the movie is being put in the library', async () => {
	film();
	// Downloaded. Radarr is copying it to its folder, which can take minutes, and no file is known yet.
	Object.assign(work.rows.radarr[0], { movieId: 31, trackedDownloadState: 'importing', status: 'completed', sizeleft: 0 });
	const r = asked('movie', 501, 2, 2);
	await reload();
	await friend.post('/requests?/cancel', { id: String(r.id) });
	expect(left()).toEqual([r.id]);
});

it('keeps the request when the movie arrives right after the first look', async () => {
	film();
	Object.defineProperty(shelf.movie, 'hasFile', { enumerable: true, configurable: true, get: () => shelf.asked.some((a) => a.includes('PUT /movie/editor')), set() {} });
	work.rows.radarr = work.rows.radarr.filter((x) => x.movieId !== 31);
	const r = asked('movie', 501, 2, 2);
	await reload();
	await friend.post('/requests?/cancel', { id: String(r.id) });
	expect(shelf.movie.hasFile).toBe(true);
	expect(left()).toEqual([r.id]);
});

it('keeps the request with a limit when its season still comes along in somebody else’s download', async () => {
	seerrState.media[0].seasons = [];
	const r = asked('tv', 9201, 2, 2, [2], { tvdbId: 8201 });
	asked('tv', 9201, 3, 2, [3]);
	// One download with a season of each.
	const [a, b] = work.rows.sonarr.filter((x) => x.seriesId === 12) as { downloadId?: string; episode?: object }[];
	Object.assign(b, { downloadId: a.downloadId, episode: { ...b.episode, seasonNumber: 3 } });
	await reload();
	seerrState.limited = [2];
	await friend.post('/title/201?/cancel', { id: String(r.id) });
	expect(work.rows.sonarr.filter((x) => x.seriesId === 12)).toHaveLength(2);
	expect(left()).toContain(r.id);
});

it('goes on looking when it was too late to cancel', async () => {
	film();
	Object.defineProperty(shelf.movie, 'hasFile', { enumerable: true, configurable: true, get: () => shelf.asked.some((a) => a.includes('PUT /movie/editor')), set() {} });
	work.rows.radarr = work.rows.radarr.filter((x) => x.movieId !== 31);
	const r = asked('movie', 501, 2, 2);
	await reload();
	expect((await friend.post('/requests?/cancel', { id: String(r.id) })).html).toContain('already been downloaded');
	expect(sent()).toEqual([false, true].map((on) => `radarr PUT /movie/editor {"movieIds":[31],"monitored":${on}}`));
});
