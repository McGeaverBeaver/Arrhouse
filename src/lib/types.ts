/** The id of a role: viewer, family, admin, or one that an admin added. See roles.ts. */
export type Role = string;

export interface SessionUser {
	id: string;
	name: string;
	email: string;
	role: Role;
	/** 'local' is local login, with a code from the log, 'oidc' is authentik. The others are an account on the media server. */
	kind: 'local' | 'oidc' | 'plex' | 'jellyfin';
	/** The person's authentik groups. None when they came in another way. */
	groups: string[];
}

export interface Card {
	key: string;
	title: string;
	/** Second line under the poster, such as "3 new episodes". */
	note: string;
	meta: string;
	summary: string;
	/** Picture addresses, empty when the server has none. */
	poster: string;
	backdrop: string;
}

/** Someone in the cast, or who made it. `photo` and `href` are empty for whoever has none. */
export interface Who { name: string; role: string; photo: string; fame: 'star' | 'trending' | ''; href: string; studio?: boolean }

export interface Day {
	name: string;
	/** "Fri", for the row of days on a phone. */
	short: string;
	number: number;
	date: string;
	items: Coming[];
}

/** One of the days on the page of a month. */
export interface MonthDay extends Day { /** "Friday". */ long: string; today: boolean; past: boolean; /** In the month before or after. */ out: boolean }

/** Something that arrives this week: a line in the guide, and a preview. */
export interface Coming {
	kind: 'movie' | 'show';
	title: string;
	/** What the guide says next to the title, such as "9:00 PM", "FX" and "S2 E4". */
	time: string;
	channel: string;
	/** The address of the channel's logo, empty when there is none. */
	logo: string;
	number: string;
	/** Which episode, and when, in full. */
	line: string;
	/** The name of the episode. */
	episode: string;
	text: string;
	poster: string;
	backdrop: string;
	/** Its own page, empty when it has none yet. */
	href: string;
	/** Where it plays, empty while it isn't in the library. */
	play: string;
}

/** What the preview shows before someone goes to the whole page. */
export interface Peek extends Omit<Coming, 'time' | 'channel' | 'logo' | 'number'> {
	more: string;
	status?: Status;
	request?: string;
	/** A show that can be requested, by season. */
	seasons?: string;
	run?: Run | '';
}

/** What the preview looks up once it's open. */
export interface Extras { /** Keys of YouTube. */ trailers: string[]; run: Run | ''; /** For looking for a trailer, when there is none. */ year: string; series?: Place | null; /** Whether they hear about it. Nothing when there is nothing to hear. */ bell?: boolean | null; /** The same title by its number, for that. */ slug?: string }

/** Apps for phones that can be opened from a link. */
export const NATIVES = ['plex', 'immich', 'nextcloud', 'homeassistant', 'bitwarden'] as const;
export type Native = (typeof NATIVES)[number];

export interface Tile {
	id: number;
	name: string;
	description: string;
	url: string;
	group: string;
	/** Anyone who fits one thing in this list sees it. What can be in it is in seen.ts. */
	seenBy: string[];
	hidden: boolean;
	/** The phone app that opens instead of the website, or empty. */
	/** What an admin picked for phones. Empty lets the app go by what the site turned out to be. */
	native: Native | 'web' | '';
	/** The known app this site turned out to be. */
	seems: Native | '';
	/** Where its icon is, or empty for the first letter. */
	icon: string;
	/** Another address to take the icon from, for apps behind a sign-in page. */
	iconFrom: string;
	/** An admin added the icon as a file. */
	iconSet: boolean;
}

/** An app as someone sees it. */
export interface MyTile extends Pick<Tile, 'id' | 'name' | 'description' | 'url' | 'group' | 'icon'> { native: Native | ''; /** They turned it off, so it is in neither their menu nor their Apps page. */ away: boolean }
/** A group of apps, in order. */
export interface AppGroup<T> { name: string; tiles: T[] }

/** Where a title or request stands. */
export interface Status {
	state: 'ready' | 'partial' | 'none' | 'waiting' | 'approved' | 'downloading' | 'stuck' | 'declined' | 'blocked' | 'elsewhere';
	/** 1 requested, 2 approved, 3 downloading, 4 ready, 0 when the progress line doesn't apply. */
	step: number;
	text: string;
	percent: number | null;
	/** It says when something comes out, which should catch the eye. */
	soon?: boolean;
}

/** Where other apps answered, and the username that Sonarr or Radarr uses for NZBGet. */
export type Around = Partial<Record<'seerr' | 'sonarr' | 'radarr' | 'tautulli' | 'sabnzbd' | 'nzbget' | 'user', string>>;

/** A title that drops down under the search box. */
export interface Suggestion {
	key: string;
	title: string;
	line: string;
	poster: string;
	href: string;
	state: Status['state'];
	status: string;
	/** A person or a studio, with a page of their own. */
	who?: 'person' | 'studio' | 'genre';
	place?: Place;
	/** It is exactly what was typed, or belongs to that. */
	top?: boolean;
	/** It only comes close to what was typed. */
	near: boolean;
}

/** Whether a show goes on. */
export type Run = 'running' | 'ended' | 'cancelled';

/** A title from the library or from outside it, ready to show in a list. */
/** What a list of results can be filtered and sorted by. */
export interface Facts { genres: string[]; date: string; language: string; score: number; /** What the person who was searched for did for it, such as "Actor". */ roles?: string[]; }
/** Where a movie is in its series. */
export interface Place { id: number; name: string; at: number; of: number }
/** What somebody can still ask for. `null` is without a limit. */
export interface Left { most: number; left: number; days: number; /** When there is room again, as a date. */ next: string }
export interface SeriesMovie { key: string; title: string; year: string; poster: string; status: Status; canRequest: boolean; /** It has no date yet, or one in the future. */ soon: boolean }
export interface SeriesList { name: string; movies: SeriesMovie[]; left: Left | null; /** How many of them don't wait for an admin. `null` when that isn't counted. */ sure: Left | null }

export interface Found extends Card {
	place?: Place;
	href: string;
	status: Status;
	/** Set when it can be played. */
	play: string;
	/** Set when a movie can be requested straight from the list. */
	request: string;
	/** Set when it's a show that can be requested, by season. */
	seasons?: string;
	/** Who asked for it, while it is on its way. */
	asked?: string;
	/** Only for shows. Empty as long as that isn't known. */
	run?: Run | '';
	/** What the person somebody looks for did there, when they aren't in it. */
	job?: string;
}

/** A season to ask for. `text` says where it stands. */
export interface AskSeason { number: number; name: string; episodes: number; text: string; canRequest: boolean; /** Whether its episodes can be asked for one by one. */ pick: boolean; /** When it came out. Empty while it hasn't. */ year: string }
/** What is approved by itself for somebody, of one show. `show` is the most of this show, or 0, and `left` is what is left for all of them, or null without a limit. */
export interface Room { itself: boolean; had: number[]; show: number; left: number | null }
export interface AskShow { seasons: AskSeason[]; room: Room }
export interface AskEpisode { number: number; title: string; /** Why it can't be asked for. Empty when it can. */ text: string; canRequest: boolean }

/** An own request that can be cancelled. `part` is only there when there is more than one. */
export interface Cancel { id: number; part: string; started: boolean; /** It has waited for some days. */ waits: Waits | null }
/** How long an own request has waited, whether the admins can be reminded now, and when they last were. */
export interface Waits { days: string; remind: boolean; sent: string }
/** Where a part of what was asked for stands. */
export interface AskedPart { status: Status; asked: string; started: boolean }

/** A title that nobody may ask for. */
export interface BlockedCard { slug: string; title: string; poster: string; line: string }
export interface RequestCard {
	id: number;
	href: string;
	title: string;
	poster: string;
	/** Which seasons, such as "Seasons 2 and 3". */
	part: string;
	who: string;
	status: Status;
	canCancel: boolean;
	/** Somebody who decides about requests may cancel it for everyone who asked, by the name of the title. */
	canStop: string;
	/** Whether everyone who asked hears about it. */
	hears: boolean;
	/** It was approved already, so cancelling stops something. */
	started: boolean;
	waits: Waits | null;
	/** For who decides: when whoever asked sent a reminder. */
	reminded: string;
	canDecide: boolean;
	/** For approving only some of them. Empty when there is nothing to choose. */
	seasons: number[];
	canRetry: boolean;
	/** For approving with another quality. Empty when nothing can be picked. */
	qualities: { id: number; name: string }[];
	usual: string;
}

/** What is planned for tonight. */

// ---- Activity.

/** One line with a poster. */
export interface Line { id: string; title: string; poster: string; href: string }
export interface Problem extends Line {
	/** Who asked for it, or where it is in the process. */
	note: string;
	/** Somebody did something about it, but it didn't work. */
	back: string;
	reason: string;
	/** It most likely is the right one, and only its name is unusual. */
	likely: boolean;
	/** What came and what should have come. Empty when the reason isn't about that. */
	got: string;
	file: string;
	expected: string;
	/** Sonarr or Radarr, and its own words. */
	app: string;
	said: string[];
	/** Downloaded, but not added to the library. */
	waiting: boolean;
	canRetry: boolean;
}
export interface Download extends Line { note: string; percent: number; paused: boolean; canPause: boolean; canMove: boolean; canRetry: boolean }
/**
 * How much of the upload at home is left, in percent, or null as long as that is being counted. The numbers behind it
 * are in Mbps: what Plex uses, or the whole home when Plex has no limit, and what is still `free` for it. `live` when there is more to ask than Plex, and
 * `down` when that doesn't answer and there is nothing else to go by.
 */
export interface Capacity { left: number | null; live?: true; down?: true; used?: number; free?: number; warn?: string }
export interface Watching extends Line {
	/** The name of the person, which stands out from the rest. */
	who: string;
	/** On what, and how long it still takes. */
	note: string;
	/** Not known for live TV. */
	percent: number | null;
	/** `counted` is the speed at the end, when it takes from the upload. That tells who is away from home, so only admins get it. */
	facts: { name: string; value: string; counted?: string }[];
	canStop: boolean;
	warn: string;
}
export interface LeavingSoon extends Line { note: string }

// ---- Managing a title, for admins only.

/** A whole title, one of its seasons, or one episode. */
export interface Part { season?: number; episode?: number }

export interface ManagedSeason { number: number; name: string; monitored: boolean; have: number; total: number; size: string }
/** A file on the disk. `quality` and `languages` are numbers in Sonarr or Radarr. */
export interface ManagedFile { id: number; name: string; /** Its language, sound and size, in words. */ about: string; quality: number; qualityName: string; languages: { id: number; name: string }[] }
export interface ManagedEpisode { id: number; number: number; title: string; monitored: boolean; note: string; hasFile: boolean; /** When it's on, as an ISO date. */ airs: string; /** How far its download is. */ percent: number | null; file: ManagedFile | null }
export interface Managed {
	id: number;
	kind: 'movie' | 'show';
	app: 'Radarr' | 'Sonarr';
	title: string;
	year: number | null;
	monitored: boolean;
	profile: number;
	profiles: { id: number; name: string }[];
	/** What is on the disk, in words. */
	copy: string;
	files: number;
	size: string;
	downloads: Download[];
	problems: Problem[];
	seasons: ManagedSeason[];
	/** Monitored and out, but not there. */
	missing: number;
	/** The file of a movie. */
	file: ManagedFile | null;
	/** What is set for this title alone. The names are in `OPTIONS`. */
	options: Partial<Record<Option, string>>;
	folder: string;
	tags: number[];
	tagNames: string[];
}
/** What can be set for a title, with the words of Sonarr and Radarr and ours. */
export const OPTIONS = {
	newSeasons: { all: 'Monitor', none: 'Don’t monitor' },
	type: { standard: 'Standard', daily: 'Daily', anime: 'Anime' },
	seasonFolders: { true: 'Yes', false: 'No' },
	from: { released: 'Released', inCinemas: 'In cinemas', announced: 'Announced' }
} as const;
export type Option = keyof typeof OPTIONS;
/** Which episodes get monitored, in one step. */
export const MONITORS = { all: 'All episodes', future: 'Future episodes', missing: 'Missing episodes', lastSeason: 'Latest season only', none: 'Nothing' } as const;
export type Monitors = keyof typeof MONITORS;
/** A search asks every indexer for each episode. */
export const MOST_EPISODES = 50;
/** What the service itself offers to choose from. */
export interface Choices { folders: { path: string; free: string }[]; tags: Named[]; qualities: Named[]; languages: Named[] }
export interface Named { id: number; name: string }
/** Files in the folder of a title that the service doesn't know yet. */
export interface Strays { list: string; files: { n: number; name: string; note: string; /** What it looks like. */ episodes: number[] }[]; episodes: { id: number; season: number; number: number; title: string; hasFile: boolean }[] }
export interface Release {
	/** Its place in the list the server keeps. */
	n: number;
	name: string;
	quality: string;
	/** How good the service finds that quality. */
	rank: number;
	hours: number;
	age: string;
	bytes: number;
	size: string;
	indexer: string;
	language: string;
	/** Only for torrents. */
	seeders: number | null;
	/** Why the service itself would skip it. Empty when it wouldn't. */
	against: string;
}
export type Step = 'pause' | 'resume' | 'up' | 'again' | 'remove' | 'import';
export type Change =
	| { do: 'profile'; profile: number }
	| ({ do: 'monitor'; on: boolean } & Part)
	| ({ do: 'search' } & Part)
	/** Turns down the copy that is there now, and looks for another one. `also` are the other episodes in the same file, which were shown. */
	| ({ do: 'fix'; also?: number[] } & Part)
	| { do: 'download'; id: string; what: Step }
	| { do: 'get'; list: string; n: number }
	/** `files` deletes files and keeps the title. `remove` takes the title out, with or without its files. */
	| ({ do: 'files'; also?: number[] } & Part)
	| { do: 'remove'; id: number; files: boolean }
	/** Gives the files the names that are set in the service. */
	| { do: 'rename'; season?: number }
	/** Looks at the disk again, and gets the latest about the title. */
	| { do: 'rescan' }
	/** PrunerrXT's list of what leaves the library. Nothing goes at once. */
	/** `copy` is PrunerrXT's own number, for a title that it has more than once. */
	| { do: 'protect'; on: boolean; copy?: string }
	| { do: 'leave'; days: number; copy?: string }
	| { do: 'stay'; copy?: string }
	/** Looks for what is monitored and out, but not there. */
	| { do: 'missing' }
	| { do: 'monitors'; how: Monitors }
	| { do: 'option'; name: Option; value: string }
	| { do: 'folder'; to: string; move: boolean }
	/** `add` is the name of one that isn't there yet. */
	| { do: 'tags'; tags: number[]; add: string }
	| { do: 'details'; file: number; quality: number; languages: number[] }
	| { do: 'many'; episodes: number[]; what: 'search' | 'on' | 'off' | 'files'; also?: number[] }
	/** Files from the list that the server keeps. */
	| { do: 'add'; list: string; files: { n: number; episodes: number[] }[] };

/** An episode that would lose its file along with another one, because one file holds both. */
export interface Sharing { id: number; name: string }
/** A file that gets another name, and something that happened to a title. */
export interface Rename { from: string; to: string }
export interface Past { what: string; when: string; name: string }

// ---- The Library, for library managers.

export interface LibraryItem { id: number; /** For the Manage panel. */ at: string; title: string; year: string; copy: string; /** The first part of that, without the size. */ stand: string; missing: boolean; monitored: boolean; poster: string; /** In bytes. */ size: number; /** What is set for it. */ quality: string; genres: string[]; /** Only sent for the overview. */ summary: string }
/** How the Library looks. Each browser remembers its own. */
export const VIEWS = { grid: 'Grid', list: 'List', overview: 'Overview' } as const;
export type LibraryView = keyof typeof VIEWS;
export const TAGS = { add: 'Add', remove: 'Take off', replace: 'Replace with' } as const;
/** What is set for several titles in one step. What isn't in it stays as it is. */
export interface BulkSet {
	monitored?: boolean; monitors?: Monitors; profile?: number; options?: Partial<Record<Option, string>>;
	folder?: { to: string; move: boolean };
	tags?: { how: keyof typeof TAGS; ids: number[]; /** A new one, by its name. */ add: string };
	/** In the library cleanup. A number is the days until they are removed. */
	cleanup?: 'free' | 'protected' | number;
}
/** What there is to choose from for several titles. */
export interface BulkChoices { folders: string[]; tags: Named[]; cleanup: boolean }
/** A title that is selected in the Library. The name goes along with a change, so the server can see that it is about the same title. */
export interface Picked { title: string; /** In bytes. */ size: number }
export type Bulk = { do: 'set'; set: BulkSet } | { do: 'search' } | { do: 'rename' } | { do: 'rescan' } | { do: 'remove'; files: boolean };
/** A long job for Radarr or Sonarr, which goes on without anyone looking. `who` is only there for admins, and when it isn't their own. */
export interface TaskLine { id: number; name: string; about: string; state: 'waiting' | 'running' | 'done' | 'stopped' | 'failed'; done: number; total: number; note: string; stopping: boolean; who: string }
/** A search asks every indexer for each title, and those shut people out who ask too much. */
export const MOST_SEARCHES = 100;
/** A title that can be added. `at` is set when it is there already. */
export interface NewTitle { id: number; title: string; year: string; summary: string; poster: string; at: string }
/** The upload limit in Plex's own settings. `other` is for sites without Plex. */
export type PlexLimit = { state: 'set'; mbps: number } | { state: 'none' | 'unknown' | 'other' };
/** What a name finds in Radarr or Sonarr. */
export interface NewTitles { app: string; titles: NewTitle[]; meant: string[]; problem: string; profiles: { id: number; name: string }[] }
/** Where a new title can go. */
export interface Folders { folders: { path: string; free: string }[]; problem: string }
export interface Added { message: string; log: string }

/** After how many days PrunerrXT may delete a title. */
export const WAITS = [7, 14, 30, 90];
/** Something that was about to go may be put back with the days it had left. */
export const LONGEST_WAIT = 365;
/** What PrunerrXT is going to do with a title. */
export interface Cleanup { state: 'free' | 'protected' | 'queued'; note: string; /** A protected collection holds it, so it can't be let go here. */ fixed: boolean; copy: string }

/** Something a person watched, for admins. */
export interface Watched { title: string; note: string }

// ---- Problems people report.

export const TROUBLES = {
	play: 'It won’t play, or it stops', sound: 'Wrong language or bad sound', subtitles: 'Subtitles are missing or wrong',
	picture: 'The picture looks bad', wrong: 'It’s the wrong movie or episode', other: 'Something else'
} as const;
export interface Report extends Omit<Line, 'id'> { id: number; key: string; kind: 'movie' | 'tv'; reason: string; note: string; season?: number; episode?: number }

// ---- What people may do.

/** "seerr" leaves it to what is set in Seerr. */
export const LEAVES = ['seerr', 'no', 'ask', 'auto'] as const;
export type Leave = (typeof LEAVES)[number];
export interface Rules {
	/** The Apps page and apps in the menu. */
	apps: boolean;
	movies: Leave;
	shows: Leave;
	/** The most that is approved by itself in so many days. 0 is no limit. Shows count by season. */
	movieMax: number;
	seasonMax: number;
	/** The same for the seasons of one show. */
	showMax: number;
	days: number;
}

/** The parts of the site's settings that an owner can let others manage. */
export const SITE_PARTS = ['people', 'apps', 'connections', 'sign-in', 'appearance'] as const;
export type SitePart = (typeof SITE_PARTS)[number];

/** What a role can let people do, apart from the site's own settings. See rights.ts. */
export const RIGHTS = ['movies', 'shows', 'downloads', 'requests', 'reports', 'tv', 'analytics'] as const;
export type Right = (typeof RIGHTS)[number];

/** What a site thinks of a title. `href` is its page there. */
export interface Rating {
	name: string;
	value: string;
	href: string;
}

/** What everyone watched lately, for Analytics. */
export interface Lately {
	/** Two weeks, the oldest first and today last, as 2030-01-31. */
	days: { day: string; plays: number }[];
	/** Plays that began in each hour of the day. */
	hours: number[];
	people: { name: string; seconds: number }[];
	movies: Top[];
	shows: Top[];
	/** Only Tautulli keeps this. */
	load: { most: number; at: number; converted: number; /** Percent of all plays. */ share: number } | null;
}
export interface Top { key: string; title: string; plays: number }
/** When every title was last watched by anyone. */
export interface LastPlays {
	/** What was watched before this isn't known. */
	from: number;
	keys: Map<string, number>;
	/** By `titleMark`, for a title that was added again and got another key. */
	titles: Map<string, number>;
}

export type AlertKind = 'decided' | 'ready' | 'recordings' | 'fixed' | 'follows' | 'week' | 'requests' | 'tv' | 'reports' | 'stuck' | 'failed' | 'disk' | 'backups';
/** Something that somebody wants to hear about. */
export interface BellRow { slug: string; title: string; what: string }
/** One of the notifications in Settings. */
export interface AlertRow { kind: AlertKind; name: string; /** For running the site, and not about what they asked for themselves. */ site: boolean; on: boolean }

/** How a recording that somebody asked for stands. */
export const TV_STATES = ['waiting', 'approved', 'declined', 'recorded', 'late', 'failed', 'cancelled'] as const;
export type TvState = (typeof TV_STATES)[number];
export interface TvCardRow { id: number; title: string; line: string; who: string; state: TvState; text: string; /** Only while it waits for them. */ canDecide: boolean; canCancel: boolean }
/** What the TV guide has for a search. */
export interface OnTvTime { channel: string; airing: number; line: string; /** Empty when it can be recorded or asked for. */ state: string }
export interface OnTvShow { title: string; series: string; /** The same for every new episode. */ state: string; times: OnTvTime[] }
