import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, resetSeerr, seerrState, startStandIns, type Persona } from './stand-ins.ts';

/** What the release check found in the first 1.0.70: a limit in Seerr that was passed, and cancelled episodes that were fetched after all. */
let s: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let owner: Visitor;
let friend: Visitor;
let family: Visitor;
let arr: Server;
let arrUrl = '';

interface Ep { id: number; seriesId: number; seasonNumber: number; episodeNumber: number; monitored: boolean; hasFile: boolean; airDate: string }
interface Show { id: number; title: string; tvdbId: number; monitored: boolean; seasons: { seasonNumber: number; monitored: boolean }[] }
/** A Sonarr with nothing in it, which knows one show by its number at TVDB. */
const fresh = () => ({ shows: [] as Show[], episodes: [] as Ep[], queue: [] as { id: number; seriesId: number; episode: Ep; size: number; sizeleft: number; downloadId: string; trackedDownloadState: string; trackedDownloadStatus: string }[], told: [] as { what: string; body: Record<string, unknown> }[], next: 40, down: false });
let sonarr = fresh();
const episodesFor = (seriesId: number) => [1, 2, 3, 4].flatMap((season) => [1, 2, 3, 4, 5, 6, 7, 8].map((n): Ep => ({ id: seriesId * 1000 + season * 100 + n, seriesId, seasonNumber: season, episodeNumber: n, monitored: false, hasFile: false, airDate: n === 8 ? '2099-01-01' : `2024-0${season}-0${n}` })));
const SHOW = 502;
const TVDB = 7502;
const OTHER: Record<number, number> = { 610: 7610, 611: 7611 };
const speed = { all: 0, hang: false, lookup: 0 };
const startArr = async () => {
	arr = createServer(async (req, res) => {
		const url = new URL(req.url!, 'http://x');
		const path = url.pathname.replace('/api/v3', '');
		let raw = '';
		for await (const part of req) raw += part;
		const body = raw ? JSON.parse(raw) : {};
		if (speed.hang) return;
		if (speed.all) await new Promise((g) => setTimeout(g, speed.all));
		if (path === '/series/lookup' && speed.lookup) await new Promise((g) => setTimeout(g, speed.lookup));
		const say = (value: unknown, status = 200) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
		if (sonarr.down) return say({}, 503);
		if (req.method !== 'GET') sonarr.told.push({ what: `${req.method} ${path}`, body });
		const one = path.match(/^\/series\/(\d+)$/);
		if (path === '/system/status') return say({ appName: 'Sonarr', version: '4.0', startTime: '2025-01-01T00:00:00Z' });
		if (path === '/qualityprofile') return say([{ id: 4, name: 'HD' }]);
		if (path === '/rootfolder') return say([{ path: '/data/tv', freeSpace: 1e12 }]);
		if (path === '/series/lookup') return say([{ title: 'Show', tvdbId: Number(url.searchParams.get('term')!.slice(5)), seasons: [1, 2, 3, 4].map((seasonNumber) => ({ seasonNumber, monitored: true })) }]);
		if (path === '/series' && req.method === 'POST') {
			const made = { ...body, id: ++sonarr.next } as Show;
			sonarr.shows.push(made);
			sonarr.episodes.push(...episodesFor(made.id));
			return say(made, 201);
		}
		if (path === '/series') return say(sonarr.shows.filter((x) => !url.searchParams.has('tvdbId') || x.tvdbId === Number(url.searchParams.get('tvdbId'))));
		if (one) {
			const show = sonarr.shows.find((x) => x.id === Number(one[1]));
			if (!show) return say({ message: 'NotFound' }, 404);
			if (req.method === 'PUT') {
				Object.assign(show, body);
				for (const x of show.seasons) for (const e of sonarr.episodes) if (e.seriesId === show.id && e.seasonNumber === x.seasonNumber) e.monitored = x.monitored;
			}
			return say(show);
		}
		if (path === '/episode') return say(sonarr.episodes.filter((e) => e.seriesId === Number(url.searchParams.get('seriesId'))));
		if (path === '/episode/monitor') return sonarr.episodes.filter((e) => body.episodeIds.includes(e.id)).forEach((e) => (e.monitored = body.monitored)), say([], 202);
		if (path === '/queue') return say({ totalRecords: sonarr.queue.length, records: sonarr.queue });
		if (path.startsWith('/queue/')) return (sonarr.queue = sonarr.queue.filter((q) => !path.endsWith(`/${q.id}`))), say({});
		if (path === '/command') return say({ id: 1 }, 201);
		say([]);
	});
	await new Promise<void>((go) => arr.listen(0, '127.0.0.1', go));
	arrUrl = `http://127.0.0.1:${(arr.address() as AddressInfo).port}`;
};
const as = async (p: Persona) => {
	control.person = p;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
};
/** What the site answered to a button. */
const said = (at: { html: string }) => at.html.match(/\bmessage:"([^"]*)"/)?.[1] ?? '';
beforeAll(async () => {
	s = await startStandIns();
	await startArr();
	app = await new App({ PLEX_TV_URL: s.tv, TMDB_IMAGE_URL: s.seerr }).start({ LOCAL_LOGIN: 'true' });
	owner = new Visitor(app.url);
	await owner.post('/auth/local', { code: app.code() });
	await owner.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	seerrState.tvdb = { [SHOW]: TVDB, ...OTHER };
	for (const id of ['plex', 'seerr'] as const) await owner.post('/manage?/save', { id, url: s[id], key: KEYS[id] });
	await owner.post('/manage?/save', { id: 'sonarr', url: arrUrl, key: 'key' });
	friend = await as(PEOPLE.friend);
	family = await as(PEOPLE.family);
}, 60_000);
afterAll(async () => {
	await app?.stop();
	s?.close();
	arr?.close();
});
const rules = (shows: string, seasonMax = '') => owner.post('/manage/people', { id: 'u-friend', rules: 'own', apps: 'on', movies: 'seerr', shows, movieMax: '', seasonMax, days: '7' });
beforeEach(async () => {
	resetSeerr();
	seerrState.limited = [];
	seerrState.users[2].email = PEOPLE.family.email;
	sonarr = fresh();
	// Whatever is left of the last test.
	sql('DELETE FROM episode_requests');
	sql('DELETE FROM approvals');
	await owner.post('/manage?/save', { id: 'seerr', url: s.seerr, key: KEYS.seerr });
	await rules('seerr');
});

function sql(text: string) {
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	try {
		return db.prepare(text).all();
	} finally {
		db.close();
	}
}
interface Stored { id: number; user_id: string; season: number; episodes: string; status: number; ids: string }
const stored = () => sql('SELECT * FROM episode_requests ORDER BY id') as unknown as Stored[];
const ask = (who: Visitor, ...episodes: string[]) => who.post(`/title/tv-${SHOW}?/request`, { title: `tv-${SHOW}`, episode: episodes });
const wanted = () => sonarr.episodes.filter((e) => e.monitored).map((e) => `${e.seasonNumber}-${e.episodeNumber}`);
const downloading = (season: number, numbers: number[], state = 'downloading') => {
	for (const n of numbers) sonarr.queue.push({ id: sonarr.queue.length + 1, seriesId: sonarr.next, episode: sonarr.episodes.find((e) => e.seasonNumber === season && e.episodeNumber === n)!, size: 100, sizeleft: 50, downloadId: `d${season}-${numbers.join()}`, trackedDownloadState: state, trackedDownloadStatus: 'ok' });
};


const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const askOf=(who:Visitor,show:number,...e:string[])=>who.post(`/title/tv-${show}?/request`,{title:`tv-${show}`,episode:e});
const cancel=(who:Visitor,id:number)=>who.post('/requests?/cancel',{id:String(-id)});
const connect=()=>owner.post('/manage?/save',{id:'seerr',url:s.seerr,key:KEYS.seerr});
const season=(id:number,status:number,who:number,n:number,show?:number)=>{const at=new Date(Date.now()-3_600_000).toISOString();const media={id:90+id,tmdbId:SHOW,tvdbId:TVDB,mediaType:'tv' as const,status:3,seasons:[{seasonNumber:n,status:3}],downloadStatus:[],serviceId:1,externalServiceId:show??sonarr.shows[0]?.id};seerrState.media.push(media as never);seerrState.requests.push({id,status,type:'tv',is4k:false,createdAt:at,updatedAt:at,media,seasons:[{seasonNumber:n,status}],requestedBy:seerrState.users[who]} as never)};

it.for([['auto', ''], ['auto', '5']])('keeps to a limit in Seerr when the rule here is %s with limit "%s"', async ([rule, most]) => {
	seerrState.users[1].permissions = 32 | 128;
	seerrState.limited = [2];
	await rules(rule, most);
	await connect();
	expect(said(await ask(friend, '1-1'))).toContain('waiting for approval');
});

it('stops an episode although somebody’s whole season still waits for approval', async () => {
	await rules('auto');
	await ask(friend, '1-2');
	season(901, 1, 2, 1);
	await connect();
	downloading(1, [2]);
	expect(said(await cancel(friend, stored()[0].id))).toContain('Request cancelled.');
	await owner.post('/requests?/decide', { id: '901', choice: 'decline' });
	// Nobody has a request for it anymore.
	expect(wanted()).toEqual([]);
	expect(sonarr.queue).toEqual([]);
});

it('doesn’t add a show whose request was cancelled while another one was being added', async () => {
	await rules('auto');
	Object.assign(speed, { all: 100, lookup: 1500 });
	try {
		const first = askOf(friend, 610, '1-1');
		await pause(300);
		const second = askOf(friend, SHOW, '1-2');
		const mine = () => (sql(`SELECT id FROM episode_requests WHERE tmdb = ${SHOW}`) as { id: number }[])[0]?.id;
		await expect.poll(mine, { timeout: 5000 }).toBeTruthy();
		expect(said(await cancel(friend, mine()))).toContain('Request cancelled.');
		await Promise.all([first, second]);
		await pause(6000);
		expect(mine()).toBeUndefined();
		expect(sonarr.shows.map((x) => x.tvdbId)).toEqual([7610]);
	} finally {
		Object.assign(speed, { all: 0, lookup: 0 });
	}
}, 30_000);
