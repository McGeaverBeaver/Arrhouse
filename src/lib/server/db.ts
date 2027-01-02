import { DatabaseSync } from 'node:sqlite';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_DIR } from './env.js';
import { decrypt, encrypt } from './crypto.js';

const file = join(CONFIG_DIR, 'home.db');
export const db = new DatabaseSync(file);
// It holds people's addresses, so only the user this runs as may read it.
for (const f of [file, `${file}-wal`, `${file}-shm`]) {
	try {
		chmodSync(f, 0o600);
	} catch {
		// Not there yet, and then it is made like the first one. Some shares don't know about this at all.
	}
}
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	email TEXT NOT NULL,
	role TEXT NOT NULL,
	plex_account TEXT NOT NULL DEFAULT '',
	last_seen INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	kind TEXT NOT NULL,
	name TEXT NOT NULL,
	email TEXT NOT NULL,
	role TEXT NOT NULL,
	refresh_token TEXT,
	checked_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
	key TEXT PRIMARY KEY,
	section TEXT NOT NULL,
	type TEXT NOT NULL,
	title TEXT NOT NULL,
	search TEXT NOT NULL,
	year INTEGER,
	summary TEXT NOT NULL,
	genre TEXT NOT NULL,
	duration INTEGER,
	seasons INTEGER,
	thumb TEXT,
	art TEXT,
	guids TEXT NOT NULL,
	added_at INTEGER NOT NULL,
	-- Who made it, each name between two bars.
	studios TEXT NOT NULL DEFAULT ''
);
-- What each account on Jellyfin may see. Plex shares whole libraries, so it needs no such list.
CREATE TABLE IF NOT EXISTS sees (who TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (who, key)) WITHOUT ROWID;
-- The language a title was made in, by TMDB. It never changes, so each one is only asked for once.
CREATE TABLE IF NOT EXISTS languages (title TEXT PRIMARY KEY, language TEXT NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS items_recent ON items (type, added_at DESC);

CREATE TABLE IF NOT EXISTS tiles (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	url TEXT NOT NULL,
	grp TEXT NOT NULL DEFAULT '',
	min_role TEXT NOT NULL DEFAULT 'viewer',
	hidden INTEGER NOT NULL DEFAULT 0,
	position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS icons (
	tile_id INTEGER PRIMARY KEY REFERENCES tiles (id) ON DELETE CASCADE,
	uploaded INTEGER NOT NULL,
	asked TEXT NOT NULL,
	bytes BLOB,
	at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS choices (
	user_id TEXT NOT NULL,
	tile_id INTEGER NOT NULL REFERENCES tiles (id) ON DELETE CASCADE,
	choice TEXT NOT NULL,
	at INTEGER NOT NULL,
	PRIMARY KEY (user_id, tile_id)
);

-- Apps someone took off their own Apps page.
CREATE TABLE IF NOT EXISTS put_away (
	user_id TEXT NOT NULL,
	tile_id INTEGER NOT NULL REFERENCES tiles (id) ON DELETE CASCADE,
	PRIMARY KEY (user_id, tile_id)
);

-- Filters someone saved for themselves on a page behind a row of Home.
CREATE TABLE IF NOT EXISTS favorites (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	page TEXT NOT NULL,
	name TEXT NOT NULL,
	query TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ready (request_id INTEGER PRIMARY KEY);
-- Downloaded, and since when it is waited for in the library.
CREATE TABLE IF NOT EXISTS landing (request_id INTEGER PRIMARY KEY, at INTEGER NOT NULL);
-- What was noticed about each request: that it waits, was approved, or was declined.
CREATE TABLE IF NOT EXISTS news (request_id INTEGER NOT NULL, what TEXT NOT NULL, PRIMARY KEY (request_id, what));

CREATE TABLE IF NOT EXISTS pushes (
	endpoint TEXT PRIMARY KEY,
	user_id TEXT NOT NULL,
	keys TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reports (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	who TEXT NOT NULL,
	key TEXT NOT NULL,
	title TEXT NOT NULL,
	what TEXT NOT NULL,
	note TEXT NOT NULL,
	season INTEGER,
	episode INTEGER,
	at INTEGER NOT NULL,
	done INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS approvals (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	kind TEXT NOT NULL,
	n INTEGER NOT NULL,
	at INTEGER NOT NULL,
	tmdb INTEGER NOT NULL DEFAULT 0,
	seasons TEXT NOT NULL DEFAULT '[]'
);

-- Requests for single episodes, which Seerr can't take. paid is when one counted against the limit, and ids are the episodes in Sonarr.
CREATE TABLE IF NOT EXISTS episode_requests (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	who TEXT NOT NULL,
	tmdb INTEGER NOT NULL,
	season INTEGER NOT NULL,
	episodes TEXT NOT NULL,
	status INTEGER NOT NULL,
	paid INTEGER NOT NULL DEFAULT 0,
	series INTEGER NOT NULL DEFAULT 0,
	ids TEXT NOT NULL DEFAULT '[]',
	made INTEGER NOT NULL,
	changed INTEGER NOT NULL
);

-- Recordings that somebody asked for. Without an airing it is every new episode.
CREATE TABLE IF NOT EXISTS tv_requests (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	who TEXT NOT NULL,
	title TEXT NOT NULL,
	series TEXT NOT NULL DEFAULT '',
	channel TEXT NOT NULL DEFAULT '',
	place TEXT NOT NULL DEFAULT '',
	airing INTEGER NOT NULL DEFAULT 0,
	ending INTEGER NOT NULL DEFAULT 0,
	status TEXT NOT NULL,
	made INTEGER NOT NULL,
	changed INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS seerr_before (account INTEGER NOT NULL, who TEXT NOT NULL DEFAULT '', permissions INTEGER NOT NULL, given INTEGER, PRIMARY KEY (account, who));

CREATE TABLE IF NOT EXISTS reminders (request INTEGER PRIMARY KEY, title TEXT NOT NULL, at INTEGER NOT NULL);

-- Series whose new movies are added by themselves, and the movies that won't be.
CREATE TABLE IF NOT EXISTS followed (
	series INTEGER PRIMARY KEY,
	name TEXT NOT NULL,
	since TEXT NOT NULL,
	checked INTEGER NOT NULL DEFAULT 0,
	problem TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS followed_movies (movie INTEGER PRIMARY KEY);

-- What somebody wants to hear about, and the last episode that was there.
CREATE TABLE IF NOT EXISTS bells (
	user_id TEXT NOT NULL,
	kind TEXT NOT NULL,
	tmdb INTEGER NOT NULL,
	title TEXT NOT NULL,
	mark INTEGER NOT NULL,
	made INTEGER NOT NULL,
	PRIMARY KEY (user_id, kind, tmdb)
);
-- What is wrong now, since when, and whether anybody was told.
CREATE TABLE IF NOT EXISTS troubles (key TEXT PRIMARY KEY, at INTEGER NOT NULL, told INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0);

-- How the streaming test went, for admins. The newest few hundred.
CREATE TABLE IF NOT EXISTS tests (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	who TEXT NOT NULL,
	at INTEGER NOT NULL,
	device TEXT NOT NULL,
	home INTEGER NOT NULL,
	level INTEGER NOT NULL,
	speed REAL NOT NULL,
	slowest REAL NOT NULL,
	idle REAL NOT NULL,
	busy REAL NOT NULL,
	missing TEXT NOT NULL
);

-- How full each disk was, once a day, to tell how fast it fills up.
CREATE TABLE IF NOT EXISTS storage (day TEXT NOT NULL, disk TEXT NOT NULL, used INTEGER NOT NULL, PRIMARY KEY (day, disk)) WITHOUT ROWID;

-- Whether shows go on, by their number at TMDB. Only kept so it isn't asked again and again.
CREATE TABLE IF NOT EXISTS shows (id INTEGER PRIMARY KEY, run TEXT NOT NULL, at INTEGER NOT NULL);

-- Long jobs for Radarr and Sonarr, and how they ended.
CREATE TABLE IF NOT EXISTS tasks (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	user_id TEXT NOT NULL,
	who TEXT NOT NULL,
	kind TEXT NOT NULL,
	about TEXT NOT NULL,
	name TEXT NOT NULL,
	total INTEGER NOT NULL,
	done INTEGER NOT NULL DEFAULT 0,
	trying INTEGER NOT NULL DEFAULT 0,
	state TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	log TEXT NOT NULL DEFAULT '',
	at INTEGER NOT NULL,
	ended INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	at INTEGER NOT NULL,
	who TEXT NOT NULL,
	action TEXT NOT NULL
);
`);

if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'seerr_user'").get()))
	db.exec('ALTER TABLE users ADD COLUMN seerr_user INTEGER NOT NULL DEFAULT 0');

// Dinner from Mealie is gone, and its tokens have no use anymore.
if (db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'mealie_household'").get()) db.exec('ALTER TABLE users DROP COLUMN mealie_household');
db.exec("DELETE FROM settings WHERE name IN ('url:mealie', 'app:mealie', 'secret:mealie')");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('items') WHERE name = 'studios'").get()))
	db.exec("ALTER TABLE items ADD COLUMN studios TEXT NOT NULL DEFAULT ''");
if (!(db.prepare("SELECT 1 FROM pragma_table_info('items') WHERE name = 'genres'").get()))
	db.exec("ALTER TABLE items ADD COLUMN genres TEXT NOT NULL DEFAULT ''");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'home_order'").get()))
	db.exec("ALTER TABLE users ADD COLUMN home_order TEXT NOT NULL DEFAULT ''");
if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'genre_defaults'").get()))
	db.exec("ALTER TABLE users ADD COLUMN genre_defaults TEXT NOT NULL DEFAULT ''");
if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'alerts'").get()))
	db.exec("ALTER TABLE users ADD COLUMN alerts TEXT NOT NULL DEFAULT ''");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'rules'").get()))
	db.exec("ALTER TABLE users ADD COLUMN rules TEXT NOT NULL DEFAULT ''");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'signed_in'").get()))
	db.exec('ALTER TABLE users ADD COLUMN signed_in INTEGER NOT NULL DEFAULT 0');

// Empty until the show is looked up again.
if (!(db.prepare("SELECT 1 FROM pragma_table_info('shows') WHERE name = 'networks'").get())) db.exec('ALTER TABLE shows ADD COLUMN networks TEXT');

if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'parts'").get()))
	db.exec("ALTER TABLE users ADD COLUMN parts TEXT NOT NULL DEFAULT ''");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'plex_id'").get())) {
	db.exec("ALTER TABLE users ADD COLUMN plex_id TEXT NOT NULL DEFAULT ''");
	db.exec("ALTER TABLE users ADD COLUMN plex_role TEXT NOT NULL DEFAULT 'viewer'");
}
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_plex ON users (plex_id) WHERE plex_id != ''");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('tiles') WHERE name = 'only_groups'").get()))
	db.exec("ALTER TABLE tiles ADD COLUMN only_groups TEXT NOT NULL DEFAULT '[]'");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('tiles') WHERE name = 'only_people'").get()))
	db.exec("ALTER TABLE tiles ADD COLUMN only_people TEXT NOT NULL DEFAULT '[]'");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('tiles') WHERE name = 'seen_by'").get()))
	db.exec("ALTER TABLE tiles ADD COLUMN seen_by TEXT NOT NULL DEFAULT ''");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('tiles') WHERE name = 'in_menu'").get()))
	db.exec('ALTER TABLE tiles ADD COLUMN in_menu INTEGER NOT NULL DEFAULT 0');

if (!(db.prepare("SELECT 1 FROM pragma_table_info('tiles') WHERE name = 'native'").get()))
	db.exec("ALTER TABLE tiles ADD COLUMN native TEXT NOT NULL DEFAULT ''");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('tiles') WHERE name = 'seems'").get()))
	db.exec("ALTER TABLE tiles ADD COLUMN seems TEXT NOT NULL DEFAULT ''");

if (!(db.prepare("SELECT 1 FROM pragma_table_info('tiles') WHERE name = 'icon_from'").get()))
	db.exec("ALTER TABLE tiles ADD COLUMN icon_from TEXT NOT NULL DEFAULT ''");

// The menu has an order of its own. It starts as the one people know.
if (!(db.prepare("SELECT 1 FROM pragma_table_info('tiles') WHERE name = 'menu_position'").get())) {
	db.exec('ALTER TABLE tiles ADD COLUMN menu_position INTEGER NOT NULL DEFAULT 0');
	db.exec('UPDATE tiles SET menu_position = position');
}

if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'app_groups'").get()))
	db.exec("ALTER TABLE users ADD COLUMN app_groups TEXT NOT NULL DEFAULT ''");

// "Hidden" used to stand next to "In menu", and read like its opposite. So it only means that the app is not in the menu.
db.exec("UPDATE choices SET choice = 'out' WHERE choice = 'hidden'");
// For a short while such an app was taken off the Apps page as well. It comes back once. What someone
// took off the page themselves, after arranging it, stays off.
if (!db.prepare("SELECT 1 FROM settings WHERE name = 'old_hidden_cleared'").get()) {
	db.exec(`DELETE FROM put_away WHERE EXISTS (SELECT 1 FROM choices c WHERE c.user_id = put_away.user_id AND c.tile_id = put_away.tile_id AND c.choice = 'out')
		OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id = put_away.user_id AND u.app_groups != '')`);
	db.exec("INSERT INTO settings (name, value) VALUES ('old_hidden_cleared', '1')");
}
if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'seerr_made'").get()))
	db.exec('ALTER TABLE users ADD COLUMN seerr_made INTEGER NOT NULL DEFAULT 0');

// The genres were off until somebody turned them on, and every saved order said so, whether anyone had chosen that or not.
// Now they are on, so that goes away once. Whoever turns them off from here on keeps it.
if (!db.prepare("SELECT 1 FROM settings WHERE name = 'genres_shown'").get()) {
	db.exec("UPDATE users SET home_order = replace(home_order, '-genres', 'genres')");
	db.exec("UPDATE settings SET value = replace(value, '-genres', 'genres') WHERE name = 'home_order'");
	db.exec("INSERT INTO settings (name, value) VALUES ('genres_shown', '1')");
}

// There used to be a menu of up to four apps, next to the list of all of them. Now there is one list, whose first apps are
// in the menu. So an admin's menu comes first in it, and then the rest. For someone with their own menu: that one,
// then what they never said anything about, then what they had taken out.
if (!(db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'app_order'").get())) {
	db.exec("ALTER TABLE users ADD COLUMN app_order TEXT NOT NULL DEFAULT ''");
	const tiles = db.prepare('SELECT id, in_menu FROM tiles ORDER BY in_menu DESC, menu_position, id').all() as { id: number; in_menu: number }[];
	tiles.forEach((t, i) => db.prepare('UPDATE tiles SET menu_position = ? WHERE id = ?').run(i + 1, t.id));
	const said = db.prepare('SELECT user_id, tile_id, choice FROM choices ORDER BY at').all() as { user_id: string; tile_id: number; choice: string }[];
	for (const user of new Set(said.map((c) => c.user_id))) {
		const theirs = said.filter((c) => c.user_id === user);
		const menu = theirs.filter((c) => c.choice === 'menu').map((c) => c.tile_id);
		const place = (id: number) => (theirs.some((c) => c.tile_id === id) ? 1 : 0);
		const rest = tiles.map((t) => t.id).filter((id) => !menu.includes(id)).sort((a, b) => place(a) - place(b));
		db.prepare('UPDATE users SET app_order = ? WHERE id = ?').run(JSON.stringify([...menu, ...rest]), user);
	}
}

// Until 1.0.8. Whether Plex only answered through its relay.
if (!(db.prepare("SELECT 1 FROM pragma_table_info('tests') WHERE name = 'relay'").get()))
	db.exec('ALTER TABLE tests ADD COLUMN relay INTEGER NOT NULL DEFAULT 0');
// Until 1.0.17. Whether the speed came straight from Plex, and what the browser said about the device.
if (!(db.prepare("SELECT 1 FROM pragma_table_info('tests') WHERE name = 'facts'").get())) {
	db.exec('ALTER TABLE tests ADD COLUMN plex INTEGER NOT NULL DEFAULT 0');
	db.exec("ALTER TABLE tests ADD COLUMN facts TEXT NOT NULL DEFAULT '[]'");
	// The address that led around a proxy isn't needed anymore.
	db.exec("DELETE FROM settings WHERE name = 'test_address'");
}

if (!(db.prepare("SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'groups'").get())) {
	db.exec("ALTER TABLE sessions ADD COLUMN groups TEXT NOT NULL DEFAULT '[]'");
	// People who are already signed in are checked again right away, so their groups are known.
	db.prepare("UPDATE sessions SET checked_at = min(checked_at, ?) WHERE kind = 'oidc'").run(Date.now() - 15 * 60_000);
}

// A device gets notifications only while the sign-in lasts that asked for them. For a device from before that was
// kept, it is known only when someone has a single sign-in. The others say so again when the site is opened there.
if (!(db.prepare("SELECT 1 FROM pragma_table_info('pushes') WHERE name = 'session'").get())) {
	db.exec("ALTER TABLE pushes ADD COLUMN session TEXT NOT NULL DEFAULT ''");
	db.exec('UPDATE pushes SET session = (SELECT id FROM sessions s WHERE s.user_id = pushes.user_id) WHERE (SELECT count(*) FROM sessions s WHERE s.user_id = pushes.user_id) = 1');
}
// Whether somebody asked for all there was of a season.
if (!(db.prepare("SELECT 1 FROM pragma_table_info('approvals') WHERE name = 'tmdb'").get())) {
	db.exec('ALTER TABLE approvals ADD COLUMN tmdb INTEGER NOT NULL DEFAULT 0');
	db.exec("ALTER TABLE approvals ADD COLUMN seasons TEXT NOT NULL DEFAULT '[]'");
}
if (!(db.prepare("SELECT 1 FROM pragma_table_info('seerr_before') WHERE name = 'who'").get()))
	db.exec(`BEGIN;
		ALTER TABLE seerr_before RENAME TO seerr_before_old;
		CREATE TABLE seerr_before (account INTEGER NOT NULL, who TEXT NOT NULL DEFAULT '', permissions INTEGER NOT NULL, given INTEGER, PRIMARY KEY (account, who));
		INSERT INTO seerr_before (account, permissions) SELECT account, permissions FROM seerr_before_old;
		DROP TABLE seerr_before_old;
		COMMIT;`);
if (!(db.prepare("SELECT 1 FROM pragma_table_info('episode_requests') WHERE name = 'whole'").get())) db.exec('ALTER TABLE episode_requests ADD COLUMN whole INTEGER NOT NULL DEFAULT 0');

const getStmt = db.prepare('SELECT value FROM settings WHERE name = ?');
const setStmt = db.prepare('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value');
const delStmt = db.prepare('DELETE FROM settings WHERE name = ?');

export function getSetting(name: string): string {
	return (getStmt.get(name) as { value: string } | undefined)?.value ?? '';
}
export function setSetting(name: string, value: string) {
	if (value === '') delStmt.run(name);
	else setStmt.run(name, value);
}
export const hasSecret = (name: string) => getSetting(`secret:${name}`) !== '';
export function getSecret(name: string): string {
	const sealed = getSetting(`secret:${name}`);
	if (!sealed) return '';
	try {
		return decrypt(sealed);
	} catch {
		console.error(`The saved key for ${name} can't be read. The encryption key may have changed. Enter it again in Settings > Connections.`);
		return '';
	}
}
export const setSecret = (name: string, value: string) => setSetting(`secret:${name}`, value && encrypt(value));

export function audit(who: string, action: string) {
	db.prepare('INSERT INTO audit (at, who, action) VALUES (?, ?, ?)').run(Date.now(), who, action);
}

/** Runs the work in one transaction, so a failure leaves nothing half done. */
export function atomically(work: () => void) {
	db.exec('BEGIN IMMEDIATE');
	try {
		work();
		db.exec('COMMIT');
	} catch (error) {
		db.exec('ROLLBACK');
		throw error;
	}
}
