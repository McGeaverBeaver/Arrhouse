import { createCipheriv, createDecipheriv, randomBytes, scrypt, type ScryptOptions } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { MAX_FAVORITE } from '#lib/browse.ts';
import { PAGES } from '#lib/home.ts';
import { motionOf } from '#lib/motion.ts';
import { isDay } from '#lib/schedule.ts';
import { areRights } from '#lib/rights.ts';
import { LEAVES, NATIVES, RIGHTS, SITE_PARTS, TROUBLES, TV_STATES } from '#lib/types.ts';
import { atomically, db, getSecret, getSetting, setSecret, setSetting } from './db.js';
import { dropGone } from './favorites.js';
import { iconType, MAX_ICON } from './icons.js';
import { background, imageType, logo, MAX_BACKGROUND, MAX_LOGO } from './logo.js';
import { cleanUrl, SERVICES } from './services/connections.js';
import { MAX_NAME, ROLE_ID } from './roles.js';
import { SEEN } from './seen.js';
import { appearance } from './settings.js';
import { isBare } from './tester.js';

/**
 * A backup is one file with everything that can't be found again: settings, saved keys, people and what they chose,
 * apps, and the history. It is locked with a password and holds the keys themselves, so it doesn't need the key file
 * of the site it came from. Who is signed in where is left out, and so is what the site reads from Plex or Jellyfin.
 *
 * The file is MAGIC, the format, a salt, an iv and a tag, and then compressed JSON.
 */

/** Goes up whenever an older version couldn't read the file: with every new table, column or setting. */
export const FORMAT = 24;
const MAGIC = Buffer.from('ARRHOUSE');
const HEAD = MAGIC.length + 1 + 16 + 12;
const TAG = 16;
export const MAX_FILE = 20_000_000;
const MAX_CONTENTS = 200_000_000;
export const MIN_PASSWORD = 10;

/** A failure with a sentence for whoever is making or restoring a backup. */
export class BackupError extends Error {}
const DAMAGED = 'This file is damaged, so nothing was changed. Try another backup.';

// ---- What belongs in it. Everything that comes back in is checked as strictly as a form.

type Check = (value: unknown) => boolean;
const text = (most = 10_000): Check => (v) => typeof v === 'string' && v.length <= most;
const whole: Check = (v) => Number.isSafeInteger(v);
const id: Check = (v) => Number.isSafeInteger(v) && (v as number) > 0;
const flag: Check = (v) => v === 0 || v === 1;
const oneOf = (list: readonly unknown[]): Check => (v) => list.includes(v);
const like = (pattern: RegExp): Check => (v) => typeof v === 'string' && v.length <= 10_000 && pattern.test(v);
const orNull = (check: Check): Check => (v) => v === null || check(v);
const orEmpty = (check: Check): Check => (v) => v === '' || check(v);
const webAddress: Check = (v) => typeof v === 'string' && v.length <= 5000 && /^https?:$/.test(URL.parse(v)?.protocol ?? '');
/** Goes into the security policy of a page. */
const bareAddress: Check = (v) => webAddress(v) && isBare(v as string);
const listOf = (check: Check): Check => (v) => Array.isArray(v) && v.every(check);
const json = (check: Check): Check => (v) => {
	if (typeof v !== 'string') return false;
	try {
		return check(JSON.parse(v));
	} catch {
		return false;
	}
};
const picture = (kind: (bytes: Uint8Array) => string | null, most: number): Check => (v) => {
	if (typeof v !== 'string' || v.length > most * 1.4 || !/^[A-Za-z0-9+/]+=*$/.test(v)) return false;
	const bytes = Buffer.from(v, 'base64');
	return bytes.length <= most && kind(bytes) !== null;
};

const limits: Check = (v) => {
	if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
	const known: Record<string, Check> = { apps: (x) => typeof x === 'boolean', movies: oneOf(LEAVES), shows: oneOf(LEAVES), movieMax: whole, seasonMax: whole, showMax: whole, days: id };
	return Object.entries(v).every(([name, value]) => Object.hasOwn(known, name) && known[name](value));
};
const appGroups = listOf((g) => typeof g === 'object' && g !== null && text()((g as { name?: unknown }).name) && listOf(whole)((g as { ids?: unknown }).ids));

/** The tables, in the order they go back in. A column that is missing in an older backup gets its usual value. */
export const TABLES: Record<string, Record<string, Check>> = {
	users: {
		id: (v) => text(500)(v) && v !== '', name: text(), email: text(), role: like(ROLE_ID), plex_account: text(), last_seen: whole, seerr_user: whole, seerr_made: whole, home_order: text(), genre_defaults: orEmpty(json((v) => typeof v === 'object' && v !== null && Object.values(v).every(text()))), rules: orEmpty(json(limits)), signed_in: whole,
		parts: orEmpty(json(listOf(oneOf([...SITE_PARTS, 'library', '-library'])))), plex_id: like(/^(\d*|[\da-f]{32})$/), plex_role: like(ROLE_ID), alerts: orEmpty(json((v) => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.entries(v).every(([k, on]) => /^[a-z]{1,20}$/.test(k) && typeof on === 'boolean'))), app_groups: orEmpty(json(appGroups)), app_order: orEmpty(json(listOf(whole)))
	},
	tiles: {
		id, name: text(), description: text(), url: webAddress, grp: text(), min_role: oneOf(['viewer', 'family', 'admin']), hidden: flag, position: whole, only_groups: json(listOf(text())), only_people: json(listOf(like(/^(id|email):./))), seen_by: orEmpty(json(listOf(like(SEEN)))),
		in_menu: flag, native: oneOf([...NATIVES, 'web', '']), seems: oneOf([...NATIVES, '']), icon_from: orEmpty(webAddress), menu_position: whole
	},
	icons: { tile_id: id, uploaded: oneOf([1]), asked: text(), bytes: picture(iconType, MAX_ICON), at: whole },
	choices: { user_id: text(500), tile_id: id, choice: text(20), at: whole },
	put_away: { user_id: text(500), tile_id: id },
	favorites: { id, user_id: text(500), page: oneOf(Object.keys(PAGES)), name: text(MAX_FAVORITE), query: text() },
	ready: { request_id: whole },
	news: { request_id: whole, what: oneOf(['waiting', 'approved', 'declined']) },
	reports: { id, user_id: text(500), who: text(), key: text(), title: text(), what: oneOf(Object.keys(TROUBLES)), note: text(), season: orNull(whole), episode: orNull(whole), at: whole, done: flag },
	approvals: { id, user_id: text(500), kind: text(20), n: whole, at: whole, tmdb: whole, seasons: json(listOf(whole)) },
	episode_requests: {
		id, user_id: text(500), who: text(), tmdb: id, season: id, episodes: json(listOf((e) => typeof e === 'object' && e !== null && id((e as Row).number) && like(/^(\d{4}-\d\d-\d\d.*)?$/)((e as Row).date))), status: oneOf([1, 2, 3, 4, 5]),
		paid: whole, series: whole, whole: oneOf([0, 1]), ids: json(listOf(id)), made: whole, changed: whole
	},
	tv_requests: { id, user_id: text(500), who: text(), title: text(), series: text(), channel: text(), place: text(), airing: whole, ending: whole, status: oneOf(TV_STATES), made: whole, changed: whole },
	bells: { user_id: text(500), kind: oneOf(['movie', 'tv']), tmdb: id, title: text(), mark: (v) => Number.isSafeInteger(v) && (v as number) >= -3, made: whole },
	followed: { series: id, name: text(), since: like(/^\d{4}-\d\d-\d\d$/), checked: whole, problem: text() },
	followed_movies: { movie: id },
	seerr_before: { account: id, permissions: whole, given: orNull(whole) },
	reminders: { request: whole, title: like(/^(movie|tv)-\d+$/), at: whole },
	audit: { id, at: whole, who: text(), action: text() }
};
/** Left out on purpose: who is signed in where, their devices, how their connections were, how full the disks were, and the copy of the library. */
export const LEFT_OUT = ['sessions', 'pushes', 'items', 'sees', 'settings', 'tests', 'languages', 'storage', 'shows', 'tasks', 'landing', 'troubles'];
/** Pictures the site found by itself are found again. */
const ONLY: Record<string, string> = { icons: 'WHERE uploaded = 1 AND bytes IS NOT NULL' };

const aRole: Check = (v) => {
	const r = v as Row;
	return typeof v === 'object' && v !== null && like(ROLE_ID)(r.id) && text(MAX_NAME)(r.name) && r.name !== '' && (r.groups === undefined || text()(r.groups)) && (r.rights === undefined || (Array.isArray(r.rights) && areRights(r.rights))) && (r.to === undefined || (like(ROLE_ID)(r.to) && r.to !== 'admin' && r.id !== 'admin' && r.id !== 'viewer'));
};
const services = Object.keys(SERVICES);
const SETTINGS: [RegExp, Check][] = [
	[/^site_name$/, text(40)],
	[/^tagline$/, text(100)],
	[/^hint$/, text(160)],
	[/^(tagline|welcome|hint)_off$/, oneOf(['1'])],
	[/^posters$/, oneOf(['1'])],
	[/^motion_(posters|drawn)$/, (v) => typeof v === 'string' && motionOf(v.split(' ')) !== null],
	[/^accent$/, like(/^#[0-9a-f]{6}$/)],
	[/^home_order$/, text(300)],
	[/^rules$/, json(limits)],
	[/^seerr_accounts$/, oneOf(['off'])],
	[/^roles$/, json(listOf(aRole))],
	[/^oidc_issuer$/, webAddress],
	[/^oidc_(client_id|(viewer|family|admin)_groups)$/, text()],
	[/^login_oidc$/, oneOf(['off'])],
	[/^login_plex$/, like(/^\S+ \d+$/)],
	[/^plex_app$/, oneOf(['off'])],
	[/^media_server$/, oneOf(['jellyfin'])],
	[/^login_jellyfin$/, like(/^[\da-f]{32} [\da-f]{32}$/)],
	[/^jellyfin_public$/, webAddress],
	[/^push_public$/, like(/^[\w-]{80,100}$/)],
	[/^(test_(server_)?|update_)off$/, oneOf(['1'])],
	[/^test_services$/, json(listOf((s) => typeof s === 'object' && s !== null && id((s as Row).id) && text(40)((s as Row).name) && (s as Row).name !== '' && bareAddress((s as Row).url) && typeof (s as Row).on === 'boolean'))],
	[/^ready_seeded$/, oneOf(['1'])],
	[/^news_from$/, webAddress],
	[new RegExp(`^url:(${services.join('|')})$`), webAddress],
	[new RegExp(`^app:(${services.join('|')})$`), like(/^\d+$/)],
	[/^opnsense_cert$/, like(/^(public|([\dA-F]{2}:){31}[\dA-F]{2})$/)],
	[/^opnsense_interface$/, like(/^\w{1,40}$/)],
	[/^opnsense_interfaces$/, json(listOf((i) => typeof i === 'object' && i !== null && like(/^\w{1,40}$/)((i as Row).id) && text(60)((i as Row).name)))],
	[/^opnsense_speed$/, like(/^[1-9]\d{0,5}$/)],
	[/^reports_aside:.{1,500}$/s, like(/^\d+$/)],
	[/^backup_to$/, oneOf(['folder', 'nextcloud', 'webdav'])],
	[/^backup_every$/, oneOf(['day', 'week', 'month'])],
	[/^backup_step$/, like(/^[1-9]\d?$/)],
	[/^backup_days$/, like(/^[1-7](,[1-7]){0,6}$/)],
	[/^backup_date$/, like(/^([1-9]|[12]\d|3[01])$/)],
	[/^backup_time$/, like(/^([01]\d|2[0-3]):[0-5]\d$/)],
	[/^backup_from$/, (v) => typeof v === 'string' && isDay(v)],
	[/^backup_keep$/, like(/^[1-9]\d{0,2}$/)],
	[/^backup_url$/, (v) => typeof v === 'string' && cleanUrl(v) === v],
	[/^backup_(user|path)$/, text(200)]
];
const SECRETS = [...services, 'oidc', 'push', 'backup', 'webdav'];
const settingOk = (name: string, value: unknown) => SETTINGS.find(([which]) => which.test(name))?.[1](value) ?? false;

type Row = Record<string, unknown>;
export interface Contents { made: number; site: string; logo: string | null; /** Not there before 1.0.36. */ background?: string | null; settings: Record<string, string>; secrets: Record<string, string>; tables: Record<string, Row[]> }

/** Null when all of it is as it should be, or else where it isn't. */
function wrong(c: Contents): string | null {
	const plain = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
	if (!plain(c) || !whole(c.made) || !text()(c.site) || !plain(c.settings) || !plain(c.secrets) || !plain(c.tables)) return 'its outline';
	if (c.logo !== null && !picture(imageType, MAX_LOGO)(c.logo)) return 'the logo';
	if (c.background && !picture((bytes) => (imageType(bytes) === 'image/webp' ? 'image/webp' : null), MAX_BACKGROUND)(c.background)) return 'the background';
	for (const [name, value] of Object.entries(c.settings)) if (!settingOk(name, value)) return `the setting ${name.slice(0, 40)}`;
	for (const [name, value] of Object.entries(c.secrets)) if (!SECRETS.includes(name) || !text()(value)) return `the key ${name.slice(0, 40)}`;
	for (const [name, rows] of Object.entries(c.tables)) {
		if (!Object.hasOwn(TABLES, name) || !Array.isArray(rows)) return `the table ${name.slice(0, 40)}`;
		const columns = TABLES[name];
		for (const row of rows) {
			if (!plain(row)) return `a row of ${name}`;
			for (const [column, value] of Object.entries(row)) if (!Object.hasOwn(columns, column) || !columns[column](value)) return `${name}, ${column.slice(0, 40)}`;
		}
	}
	return null;
}

/** A newer version may have given a role a right that isn't known here, and that shouldn't stop a backup. */
function withKnownRights(roles: string): string {
	try {
		return JSON.stringify((JSON.parse(roles) as { rights?: unknown }[]).map((r) => (Array.isArray(r.rights) ? { ...r, rights: RIGHTS.filter((x) => (r.rights as unknown[]).includes(x)) } : r)));
	} catch {
		// The check says what is wrong with it.
		return roles;
	}
}

/** `anyway` also takes a site with something wrong in it, for when it is about to be replaced. */
function collect(anyway: boolean): Contents {
	const settings: Record<string, string> = {};
	for (const { name, value } of db.prepare('SELECT name, value FROM settings').all() as { name: string; value: string }[]) if (SETTINGS.some(([which]) => which.test(name))) settings[name] = name === 'roles' ? withKnownRights(value) : value;
	const secrets: Record<string, string> = {};
	for (const name of SECRETS) {
		const value = getSecret(name);
		if (value) secrets[name] = value;
		else if (getSetting(`secret:${name}`) && !anyway) throw new BackupError(`The saved key for ${Object.hasOwn(SERVICES, name) ? SERVICES[name as keyof typeof SERVICES].name : name} can’t be read, so it can’t be backed up. Enter it again first.`);
	}
	const tables: Record<string, Row[]> = {};
	for (const [table, columns] of Object.entries(TABLES))
		tables[table] = (db.prepare(`SELECT ${Object.keys(columns).join(', ')} FROM ${table} ${ONLY[table] ?? ''}`).all() as Row[]).map((row) => ({ ...row, ...(row.bytes instanceof Uint8Array ? { bytes: Buffer.from(row.bytes).toString('base64') } : {}) }));
	return { made: Date.now(), site: appearance().name, logo: logo.read()?.toString('base64') ?? null, background: background.read()?.toString('base64') ?? null, settings, secrets, tables };
}

// ---- Locking and opening it.

const derive = promisify<string, Buffer, number, ScryptOptions, Buffer>(scrypt);
const [zip, unzip] = [promisify(gzip), promisify(gunzip)];
/** Slow on purpose, and it takes 128 MB for a moment. So only one runs at a time. */
let last: Promise<unknown> = Promise.resolve();
function keyFrom(password: string, salt: Buffer): Promise<Buffer> {
	const next = last.then(() => derive(password.normalize('NFC'), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 2 ** 28 }));
	last = next.catch(() => {});
	return next;
}

export async function makeBackup(password: string, anyway = false): Promise<Buffer> {
	const contents = collect(anyway);
	// A backup nobody can put back is worse than none, so it goes through the same checks as when it is restored.
	const bad = wrong(contents);
	if (bad && !anyway) {
		console.error('No backup was made, because it could not be restored:', bad);
		throw new BackupError('Something in this site’s data isn’t as expected, so no backup was made. The container’s log says what.');
	}
	const head = Buffer.concat([MAGIC, Buffer.from([FORMAT]), randomBytes(16), randomBytes(12)]);
	const cipher = createCipheriv('aes-256-gcm', await keyFrom(password, head.subarray(9, 25)), head.subarray(25, HEAD));
	cipher.setAAD(head);
	const body = Buffer.concat([cipher.update(await zip(JSON.stringify(contents))), cipher.final()]);
	const file = Buffer.concat([head, cipher.getAuthTag(), body]);
	if (file.length > MAX_FILE && !anyway) throw new BackupError('The backup would be over 20 MB, which is too big to restore. Use smaller pictures for the logo, the background and the apps.');
	return file;
}

/** Opens a backup and checks everything in it. Nothing on this site changes yet. */
export async function openBackup(file: Buffer, password: string): Promise<Contents> {
	if (file.length <= HEAD + TAG || !file.subarray(0, MAGIC.length).equals(MAGIC)) throw new BackupError('This isn’t a backup of this app.');
	const format = file[MAGIC.length];
	if (format > FORMAT) throw new BackupError('This backup was made by a newer version of this app. Update this site first, then restore it.');
	const decipher = createDecipheriv('aes-256-gcm', await keyFrom(password, file.subarray(9, 25)), file.subarray(25, HEAD));
	decipher.setAAD(file.subarray(0, HEAD));
	decipher.setAuthTag(file.subarray(HEAD, HEAD + TAG));
	let packed;
	try {
		packed = Buffer.concat([decipher.update(file.subarray(HEAD + TAG)), decipher.final()]);
	} catch {
		throw new BackupError('That password doesn’t open this file, or the file is damaged.');
	}
	let contents: Contents;
	try {
		contents = JSON.parse((await unzip(packed, { maxOutputLength: MAX_CONTENTS })).toString('utf8'));
	} catch {
		throw new BackupError(DAMAGED);
	}
	// It was a setting until 1.0.17, and nothing uses it anymore.
	delete contents?.settings?.test_address;
	const bad = wrong(contents);
	if (bad) {
		console.error('A backup was refused because of', bad);
		throw new BackupError(DAMAGED);
	}
	return contents;
}

// ---- Putting it back.

/** What is in it, for whoever has to decide. */
export const summary = (c: Contents) => {
	const people = c.tables.users ?? [];
	return {
		site: c.site, made: new Date(c.made).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' }), people: people.length,
		admins: people.filter((p) => p.role === 'admin' || p.plex_role === 'admin').map((p) => String(p.name)).slice(0, 20),
		apps: c.tables.tiles?.length ?? 0, connections: Object.keys(SERVICES).filter((s) => c.secrets[s]).map((s) => SERVICES[s as keyof typeof SERVICES].name),
		signIn: [...(c.settings.media_server === 'jellyfin' ? (c.settings.login_jellyfin ? ['Jellyfin'] : []) : c.settings.login_plex ? ['Plex'] : []), ...(c.settings.oidc_issuer && c.settings.oidc_client_id && c.settings.login_oidc !== 'off' ? ['authentik or another provider'] : [])]
	};
};
export type Summary = ReturnType<typeof summary>;

/** Replaces everything on this site, or nothing when something goes wrong. Everyone has to sign in again after it. */
export function putBack(c: Contents, also: () => void) {
	const pictures: ReturnType<typeof logo.prepare>[] = [];
	try {
		for (const [kind, bytes] of [[logo, c.logo], [background, c.background]] as const) pictures.push(kind.prepare(bytes ? Buffer.from(bytes, 'base64') : null));
	} catch (error) {
		for (const p of pictures) p.drop();
		console.error('The pictures from the backup could not be written, and nothing was changed:', error instanceof Error ? error.message : error);
		throw new BackupError('The config folder can’t be written to, so nothing was changed. Check that there is room.');
	}
	try {
		atomically(() => {
			const pushKey = getSetting('push_public');
			// What was removed here since the backup stays away, so these are added to it.
			const dealt = (db.prepare('SELECT movie FROM followed_movies').all() as { movie: number }[]).map((r) => r.movie);
			for (const table of [...Object.keys(TABLES).reverse(), 'sessions', 'items', 'sees', 'tests']) db.exec(`DELETE FROM ${table}`);
			const names = (db.prepare('SELECT name FROM settings').all() as { name: string }[]).map((s) => s.name);
			for (const name of names) if (SETTINGS.some(([which]) => which.test(name)) || name.startsWith('secret:')) setSetting(name, '');
			for (const [name, value] of Object.entries(c.settings)) setSetting(name, value);
			for (const [name, value] of Object.entries(c.secrets)) setSecret(name, value);
			for (const table of Object.keys(TABLES))
				for (const row of c.tables[table] ?? []) {
					const columns = Object.keys(row);
					db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...columns.map((name) => (name === 'bytes' ? Buffer.from(row[name] as string, 'base64') : (row[name] as string | number | null))));
				}
			// What came out since this backup may have been added and removed again, and nobody knows that anymore.
			db.prepare('UPDATE followed SET since = ?, checked = 0').run(new Date().toLocaleDateString('en-CA'));
			db.prepare('INSERT OR IGNORE INTO followed_movies (movie) SELECT value FROM json_each(?)').run(JSON.stringify(dealt));
			// The same for bells. How far a show goes is looked at once more, and what is already there when the library is read isn't news.
			db.exec('UPDATE bells SET mark = CASE WHEN mark IN (-1, -3) THEN -3 ELSE -2 END');
			dropGone();
			// A device that has notifications here goes on with them once the same person has signed in on it again.
			// Seerr may have been changed since, by this app too.
			db.exec('UPDATE seerr_before SET given = NULL');
			db.exec(getSetting('push_public') === pushKey ? "UPDATE pushes SET session = ''" : 'DELETE FROM pushes');
			also();
		});
	} catch (error) {
		for (const p of pictures) p.drop();
		console.error('A backup could not be restored, and nothing was changed:', error instanceof Error ? error.message : error);
		throw new BackupError(DAMAGED);
	}
	for (const p of pictures) p.use();
}
