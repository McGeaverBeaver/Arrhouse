import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A pretend Jellyfin. What it answers was compared with real ones, by running the same tests against those: versions
 * 10.10, 10.11 and 12. See the top of jellyfin.test.ts.
 */

const id = (name: string) => createHash('md5').update(name).digest('hex');
export const JELLYFIN_KEY = '0123456789abcdef0123456789abcdef';
export const MACHINE = id('machine');
const TICKS = 10_000_000;

interface Title { Id: string; Name: string; Type: 'Movie' | 'Series' | 'Season' | 'Episode'; folder: string; rating: number; made: number; [more: string]: unknown }
const [MOVIES, SHOWS, KIDS] = ['Movies', 'Shows', 'Kids movies'].map(id);
const hours = (n: number) => Date.now() - n * 3_600_000;

export const TITLES: Title[] = [];
const movie = (name: string, folder: string, tmdb: number, genre: string, rating: number, age: number) =>
	TITLES.push({
		Id: id(name), Name: name, Type: 'Movie', folder, rating, made: hours(age), ProductionYear: 2026, Overview: `About ${name}.`, Genres: [genre], ProviderIds: { Tmdb: String(tmdb) }, RunTimeTicks: 600 * TICKS,
		ImageTags: { Primary: id(`${name} poster`) }, BackdropImageTags: [id(`${name} wide`)], People: [{ Name: 'Mia Hart', Role: 'Keeper', Type: 'Actor', Id: id('Mia Hart'), PrimaryImageTag: 'mia' }, { Name: 'Leo Finch', Role: 'Sailor', Type: 'Actor' }, { Name: 'Somebody Else', Type: 'Director' }],
		MediaStreams: [{ Type: 'Video', Index: 0, Codec: 'h264', Width: 640, Height: 360, RealFrameRate: 5, VideoRangeType: 'SDR' }, { Type: 'Audio', Index: 1, Codec: 'aac', Channels: 1 }]
	});
const show = (name: string, tmdb: number, tvdb: number, seasons: Record<number, number>) => {
	const series = { SeriesId: id(name), SeriesName: name, folder: SHOWS, rating: 5 };
	TITLES.push({ ...series, SeriesId: undefined, SeriesName: undefined, Id: id(name), Name: name, Type: 'Series', made: hours(50), ProductionYear: 2025, Overview: `About ${name}.`, Genres: ['Sci-Fi'], ProviderIds: { Tmdb: String(tmdb), Tvdb: String(tvdb) }, ImageTags: { Primary: id(`${name} poster`) }, BackdropImageTags: [id(`${name} wide`)], People: [{ Name: 'Mia Hart', Role: 'Inspector', Type: 'Actor' }] });
	for (const [s, count] of Object.entries(seasons)) {
		const season = id(`${name} ${s}`);
		TITLES.push({ ...series, Id: season, Name: s === '0' ? 'Specials' : `Season ${s}`, Type: 'Season', made: hours(50), IndexNumber: Number(s) });
		for (let e = 1; e <= count; e++) TITLES.push({ ...series, Id: id(`${name} ${s}x${e}`), Name: `Part ${e}`, Type: 'Episode', made: hours(20), SeasonId: season, ParentIndexNumber: Number(s), IndexNumber: e, RunTimeTicks: 600 * TICKS });
	}
};
movie('The Long Tide', MOVIES, 9101, 'Drama', 5, 1);
movie('Midnight Bakery', MOVIES, 9104, 'Comedy', 5, 2);
movie('Night Terror', MOVIES, 9105, 'Horror', 17, 3);
movie('Low Orbit', MOVIES, 9108, 'Sci-Fi', 5, 4);
movie('Paper Moons', KIDS, 9107, 'Family', 0, 5);
show('Signal Station', 9203, 8203, { 1: 3, 2: 2 });
show('Little Foxes', 9202, 8202, { 0: 1, 1: 2 });
// One episode is for older people than its show.
TITLES.find((t) => t.Id === id('Signal Station 2x2'))!.rating = 17;

interface Policy { IsDisabled: boolean; IsAdministrator: boolean; EnableRemoteAccess: boolean; EnableAllFolders: boolean; EnabledFolders: string[]; MaxParentalRating: number | null }
interface User { Id: string; Name: string; password: string; Policy: Policy }
const POLICY: Policy = { IsDisabled: false, IsAdministrator: false, EnableRemoteAccess: true, EnableAllFolders: true, EnabledFolders: [], MaxParentalRating: null };
const user = (Name: string, more: Partial<Policy> = {}): User => ({ Id: id(`user ${Name}`), Name, password: `${Name}-password`, Policy: { ...POLICY, ...more } });

const DOT = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

export async function startJellyfin() {
	const users = [user('alex', { IsAdministrator: true }), user('dana', { EnableAllFolders: false, EnabledFolders: [MOVIES, SHOWS] }), user('kid', { MaxParentalRating: 10 }), user('gone'), user('home', { EnableRemoteAccess: false }), user('Zoë Ünal')];
	/** What happens on it, and what the tests can change. */
	const state = { users, down: false, version: '12.4.0', product: 'Jellyfin Server', quick: true, key: JELLYFIN_KEY, tokens: new Map<string, { user: string; device: string }>(), told: [] as string[], passwords: 0, /** Takes no change of what someone may do. */ stubborn: false, /** Stops in the middle of its answer about a new account. */ cut: false, /** Fails when asked which episodes someone may see. */ mute: false };
	const codes = new Map<string, { code: string; user: string }>();
	const played = new Map<string, { LastPlayedDate?: string; PlayCount: number; Played: boolean; PlayedPercentage?: number }>();
	const sessions = new Map<string, { Id: string; DeviceId: string; UserId: string; item?: string; ticks: number; play?: object; control: boolean; commands: string[] }>();

	const sees = (u: User | undefined, t: Title) => !u || ((u.Policy.EnableAllFolders || u.Policy.EnabledFolders.includes(t.folder)) && (u.Policy.MaxParentalRating === null || t.rating <= u.Policy.MaxParentalRating));
	const dto = (t: Title, u: User | undefined, fields: string[], userData: boolean) => {
		const { folder: _, rating: __, made, ...all } = t;
		const out: Record<string, unknown> = { ...all, ServerId: MACHINE };
		for (const f of ['ProviderIds', 'Overview', 'Genres', 'People', 'MediaStreams']) if (!fields.includes(f)) delete out[f];
		if (fields.includes('DateCreated')) out.DateCreated = new Date(made).toISOString().replace('Z', '0000Z');
		if (u && userData) out.UserData = played.get(`${u.Id} ${t.Id}`) ?? { PlayCount: 0, Played: false };
		return out;
	};

	function handler(req: IncomingMessage, res: ServerResponse, url: URL, body: string) {
		const json = (value: unknown, status = 200) => void res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(value === undefined ? '' : JSON.stringify(value));
		const stop = (status: number) => void res.writeHead(status, { 'content-type': 'text/plain' }).end('Error processing request.');
		if (state.down) return stop(503);
		const says = Object.fromEntries([...(req.headers.authorization?.match(/^MediaBrowser (.*)$/)?.[1] ?? '').matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
		const q = (name: string) => url.searchParams.get(name) ?? '';
		const at = url.pathname;
		const data = body ? JSON.parse(body) : {};
		const about = { Id: MACHINE, Version: state.version, ServerName: 'House', ProductName: state.product, StartupWizardCompleted: true };
		if (at === '/System/Info/Public') return json(about);
		const image = at.match(/^\/Items\/(\w+)\/Images\/(Primary|Backdrop)$/);
		if (image) return TITLES.some((t) => t.Id === image[1]) || (image[1] === id('Mia Hart') && url.searchParams.get('tag') === 'mia') ? void res.writeHead(200, { 'content-type': 'image/jpeg' }).end(DOT) : stop(404);

		const start = (u: User) => {
			const token = randomBytes(16).toString('hex');
			state.tokens.set(token, { user: u.Id, device: says.DeviceId });
			sessions.set(token, { Id: id(token), DeviceId: says.DeviceId, UserId: u.Id, ticks: 0, control: false, commands: [] });
			json({ User: { Id: u.Id, Name: u.Name, ServerId: MACHINE, Policy: u.Policy }, AccessToken: token, ServerId: MACHINE });
		};
		if (at === '/Users/AuthenticateByName') {
			if (!says.DeviceId || !says.Client) return stop(400);
			state.passwords++;
			const u = users.find((x) => x.Name.toLowerCase() === String(data.Username).toLowerCase());
			if (u?.Policy.IsDisabled) return stop(403);
			return u && u.password === data.Pw ? start(u) : stop(401);
		}
		if (at === '/QuickConnect/Enabled') return json(state.quick);
		if (at === '/QuickConnect/Initiate') {
			if (req.method !== 'POST') return stop(405);
			if (!state.quick) return stop(401);
			const [Secret, Code] = [randomBytes(32).toString('hex').toUpperCase(), String(100_000 + Math.floor(Math.random() * 900_000))];
			codes.set(Secret, { code: Code, user: '' });
			return json({ Authenticated: false, Secret, Code });
		}
		if (at === '/QuickConnect/Connect') {
			const c = codes.get(q('secret'));
			return c ? json({ Authenticated: c.user !== '', Secret: q('secret'), Code: c.code }) : stop(404);
		}
		if (at === '/Users/AuthenticateWithQuickConnect') {
			const u = users.find((x) => x.Id === codes.get(data.Secret)?.user);
			codes.delete(data.Secret);
			return u ? start(u) : stop(401);
		}

		// Everything else needs a key, or somebody's token.
		const mine = state.tokens.get(says.Token ?? '');
		const master = says.Token === state.key;
		if (!mine && !master) return stop(401);
		const s = sessions.get(says.Token ?? '');
		if (at === '/Sessions/Logout') return void (state.tokens.delete(says.Token), sessions.delete(says.Token), json(undefined, 204));
		if (at === '/QuickConnect/Authorize') {
			const c = [...codes.values()].find((x) => x.code === q('code'));
			if (!c || !mine) return stop(404);
			c.user = mine.user;
			return json(true);
		}
		if (at === '/Sessions/Capabilities/Full') return void (Object.assign(s!, { control: true, commands: data.SupportedCommands ?? [] }), json(undefined, 204));
		if (at === '/Sessions/Playing' || at === '/Sessions/Playing/Progress') {
			const t = TITLES.find((x) => x.Id === data.ItemId)!;
			Object.assign(s!, { item: t.Id, ticks: data.PositionTicks, play: { PositionTicks: data.PositionTicks, IsPaused: data.IsPaused ?? false, PlayMethod: data.PlayMethod, AudioStreamIndex: data.AudioStreamIndex } });
			return json(undefined, 204);
		}
		if (at === '/Sessions/Playing/Stopped') {
			const t = TITLES.find((x) => x.Id === s!.item);
			if (t) {
				const far = (data.PositionTicks / (t.RunTimeTicks as number)) * 100;
				const old = played.get(`${s!.UserId} ${t.Id}`);
				played.set(`${s!.UserId} ${t.Id}`, { LastPlayedDate: new Date().toISOString(), PlayCount: (old?.PlayCount ?? 0) + 1, Played: far >= 90, ...(far < 90 && { PlayedPercentage: far }) });
			}
			delete s!.item;
			return json(undefined, 204);
		}
		// People may only ask about themselves.
		const who = q('userId') || (mine?.user ?? '');
		if (mine && q('userId') && q('userId') !== mine.user) return stop(403);
		const u = users.find((x) => x.Id === who);
		const mark = at.match(/^\/UserPlayedItems\/(\w+)$/);
		if (mark) {
			if (req.method === 'DELETE') played.delete(`${who} ${mark[1]}`);
			else played.set(`${who} ${mark[1]}`, { LastPlayedDate: new Date().toISOString(), PlayCount: 1, Played: true });
			return json({});
		}
		if (at === '/Users/Me') return json({ Id: mine?.user });
		if (!master) return stop(403);

		if (at === '/Library/VirtualFolders') return json([['Shows', SHOWS, 'tvshows'], ['Movies', MOVIES, 'movies'], ['Kids movies', KIDS, 'movies'], ['Songs', id('Songs'), 'music']].map(([Name, ItemId, CollectionType]) => ({ Name, ItemId, CollectionType })));
		if (at === '/Users') return json(users.map(({ password: _, ...x }) => x));
		if (at === '/Users/New') {
			if (users.some((x) => x.Name.toLowerCase() === data.Name.toLowerCase())) return stop(400);
			const made = { ...user(data.Name), password: data.Password };
			users.push(made);
			const { password: _, ...rest } = made;
			if (state.cut) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"Id":');
			return json(rest);
		}
		const one = at.match(/^\/Users\/(\w+)(\/Policy)?$/);
		if (one) {
			const x = users.find((y) => y.Id === one[1]);
			if (!x) return stop(404);
			if (req.method === 'DELETE') return void (users.splice(users.indexOf(x), 1), json(undefined, 204));
			if (one[2] && state.stubborn) return stop(500);
			if (one[2]) return void (Object.assign(x.Policy, data), json(undefined, 204));
			const { password: _, ...rest } = x;
			return json(rest);
		}
		if (at === '/Sessions') {
			return json([
				...[...sessions].map(([, x]) => {
					const t = TITLES.find((y) => y.Id === x.item);
					return { Id: x.Id, DeviceId: x.DeviceId, UserId: x.UserId, UserName: users.find((y) => y.Id === x.UserId)!.Name, Client: 'Arrhouse', DeviceName: 'Living room', RemoteEndPoint: '172.17.0.1', SupportsMediaControl: x.control, SupportedCommands: x.commands, PlayState: x.play ?? {}, ...(t && { NowPlayingItem: dto(t, undefined, ['MediaStreams'], false) }) };
				}),
				// The key has a session as well, in which nothing plays.
				{ Id: id('key'), DeviceId: 'arrhouse', Client: 'Arrhouse', PlayState: {}, SupportsMediaControl: false }
			]);
		}
		const tell = at.match(/^\/Sessions\/(\w+)\/(Message|Playing\/Stop)$/);
		if (tell) return void (state.told.push(tell[2] === 'Message' ? data.Text : 'Stop'), json(undefined, 204));

		const fields = q('fields').split(',');
		const list = (all: Title[]) => {
			const from = Number(q('startIndex') || 0);
			json({ TotalRecordCount: all.length, StartIndex: from, Items: all.slice(from, q('limit') ? from + Number(q('limit')) : undefined).map((t) => dto(t, u, fields, q('enableUserData') !== 'false')) });
		};
		const inside = at.match(/^\/Shows\/(\w+)\/(Seasons|Episodes)$/);
		if (inside) {
			if (!TITLES.some((t) => t.Id === inside[1] && sees(u, t))) return stop(404);
			return list(TITLES.filter((t) => t.SeriesId === inside[1] && t.Type === (inside[2] === 'Seasons' ? 'Season' : 'Episode') && sees(u, t)));
		}
		if (at !== '/Items') return stop(404);
		const types = q('includeItemTypes').split(',').filter(Boolean);
		if (state.mute && u && types.includes('Episode')) return stop(500);
		const found = TITLES.filter((t) => sees(u, t) && (!types.length || types.includes(t.Type)) && (q('isPlayed') !== 'true' || played.get(`${who} ${t.Id}`)?.Played) && (!q('ids') || q('ids').split(',').includes(t.Id)) && (!q('parentId') || t.folder === q('parentId') || t.SeriesId === q('parentId')) && (!q('searchTerm') || t.Name.includes(q('searchTerm'))));
		const last = (t: Title) => Date.parse(played.get(`${who} ${t.Id}`)?.LastPlayedDate ?? '') || 0;
		if (q('sortBy') === 'DatePlayed') found.sort((a, b) => last(b) - last(a));
		if (q('sortBy') === 'DateCreated') found.sort((a, b) => b.made - a.made);
		if (q('sortBy') === 'SortName') found.sort((a, b) => a.Name.localeCompare(b.Name));
		list(found);
	}
	const server = createServer((req, res) => {
		let body = '';
		req.on('data', (d) => (body += d)).on('end', () => handler(req, res, new URL(req.url!, 'http://x'), body));
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: JELLYFIN_KEY, users: Object.fromEntries(users.map((x) => [x.Name, x.Id])), state, close: () => void server.close() };
}
