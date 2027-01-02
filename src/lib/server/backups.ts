import { forgetLibrary } from './services/media.js';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { daysFrom, MOST, toDay, weekday, type Schedule, type Unit } from '#lib/schedule.ts';
import type { SessionUser } from '#lib/types.ts';
import { BackupError, makeBackup, openBackup, putBack, summary, type Contents, type Summary } from './backup.js';
import { token } from './crypto.js';
import { audit, getSecret, getSetting, setSecret, setSetting } from './db.js';
import { CONFIG_DIR } from './env.js';
import { reopen } from './first.js';
import { announceLocalLogin } from './local-login.js';
import { isOwner, settleOwner, setOwner } from './owner.js';
import { tellAdmins } from './push.js';
import { refreshIcons } from './icons.js';
import { SERVICES, type ServiceId } from './services/connections.js';
import { connectionChanged } from './services/setup.js';
import { nextcloudFolder, parts, saveAt, type Dav } from './webdav.js';
import { keepPosters } from './posters.js';

const folder = join(CONFIG_DIR, 'backups');
const two = (n: number) => String(n).padStart(2, '0');
const dayOf = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
/** The day and the time here, by the time zone of this server. */
export const nowHere = (at = new Date()) => ({ day: dayOf(at), time: `${two(at.getHours())}:${two(at.getMinutes())}` });
function stamp(now = new Date()) {
	return `${dayOf(now)}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
}
export const downloadName = () => `arrhouse-backup-${stamp()}.arrhouse`;

// ---- Making them by itself.

export const MOST_KEPT = 365;
export interface Plan extends Schedule { to: 'folder' | 'nextcloud' | 'webdav'; keep: number; /** Of Nextcloud, or of the WebDAV folder itself. */ url: string; user: string; /** The folder in Nextcloud. */ path: string }

export function plan(): Plan | null {
	const to = getSetting('backup_to') as Plan['to'] | '';
	if (!to) return null;
	// The first version only knew day, week and month. Those go on from the day of the last backup.
	const from = getSetting('backup_from') || dayOf(new Date(Number(getSetting('backup_at')) || Date.now()));
	const every = (getSetting('backup_every') || 'week') as Unit;
	return {
		to, from, every, step: Math.min(MOST[every], Number(getSetting('backup_step')) || 1),
		days: getSetting('backup_days') ? getSetting('backup_days').split(',').map(Number) : [weekday(toDay(from))], date: Number(getSetting('backup_date')) || Number(from.slice(8)),
		time: getSetting('backup_time') || USUAL_TIME, keep: Number(getSetting('backup_keep')) || 7, url: getSetting('backup_url'), user: getSetting('backup_user'), path: getSetting('backup_path')
	};
}
/** What the form starts with. At night nobody notices. */
const USUAL_TIME = '04:00';
export const usual = (): Schedule => {
	const { day } = nowHere();
	return { every: 'week', step: 1, days: [weekday(toDay(day))], date: 1, time: USUAL_TIME, from: day };
};
export const lastBackup = () => ({ at: Number(getSetting('backup_at')), error: getSetting('backup_error') });
/** A backup that didn't work is something for an admin to look at. */
export const backupFailed = () => plan() !== null && getSetting('backup_error') !== '';

/** Files of this site only, because another one may keep its backups in the same folder. */
function siteId() {
	if (!getSetting('backup_id')) setSetting('backup_id', token().replace(/[^a-z0-9]/gi, '').slice(0, 6).toLowerCase());
	return getSetting('backup_id');
}
/** The ones to remove, going by names only this site gives. The names sort by date. Never the one just made: with a wrong clock it can seem the oldest. */
const tooMany = (start: string, keep: number, made: string) => (names: string[]) =>
	names.filter((n) => n.startsWith(start) && /^\d{4}-\d\d-\d\d-\d{6}\.arrhouse$/.test(n.slice(start.length))).sort().slice(0, -keep).filter((n) => n !== made);

function saveHere(start: string, file: Buffer, keep: number): string {
	mkdirSync(folder, { recursive: true, mode: 0o700 });
	const name = `${start}${stamp()}.arrhouse`;
	const partial = join(folder, `.${name}.part`);
	try {
		writeFileSync(partial, file, { mode: 0o600 });
		renameSync(partial, join(folder, name));
	} finally {
		rmSync(partial, { force: true });
	}
	for (const old of tooMany(start, keep, name)(readdirSync(folder))) rmSync(join(folder, old), { force: true });
	return name;
}

const davOf = (p: Plan, password: string): Dav =>
	p.to === 'nextcloud' ? { url: nextcloudFolder(p.url, p.user, p.path), own: parts(p.path).length, user: p.user, password } : { url: p.url, own: 1, user: p.user, password };

async function store(p: Plan, password: string, davPassword: string) {
	const file = await makeBackup(password);
	const start = `arrhouse-${siteId()}-`;
	const name = `${start}${stamp()}.arrhouse`;
	if (p.to !== 'folder') return saveAt(davOf(p, davPassword), name, file, tooMany(start, p.keep, name));
	try {
		saveHere(start, file, p.keep);
	} catch (error) {
		console.error('A backup could not be written:', error instanceof Error ? error.message : error);
		throw new BackupError('The backup could not be written to the config folder. Check that there is room.');
	}
}

const inWords = (error: unknown) => {
	if (error instanceof BackupError) return error.message;
	console.error('A backup failed:', error instanceof Error ? error.message : error);
	return 'Something went wrong. The container’s log says what.';
};
const worked = () => {
	const now = Date.now();
	setSetting('backup_at', String(now));
	// Saved while the clock of the server was ahead. Left like that, it would be time for another one every minute.
	if (Number(getSetting('backup_set')) > now) setSetting('backup_set', String(now));
	setSetting('backup_error', '');
	setSetting('backup_tried', '');
};

const samePlace = (a: Plan, b: Plan) => a.to === b.to && a.url === b.url && a.user === b.user && a.path === b.path;
/**
 * Saves how backups are made. With another place or password, one is made right away, and only when that works is
 * anything kept. Another time needs no backup to prove it.
 */
export async function savePlan(p: Plan, password: string, davPassword: string): Promise<{ problem: string; made: boolean }> {
	const old = plan();
	const made = !old || !samePlace(old, p) || getSecret('backup') !== password || getSecret('webdav') !== davPassword || getSetting('backup_error') !== '';
	if (made)
		try {
			await store(p, password, davPassword);
		} catch (error) {
			return { problem: inWords(error), made: false };
		}
	const { days, ...rest } = p;
	for (const [name, value] of Object.entries({ ...rest, days: days.join(','), set: Date.now() })) setSetting(`backup_${name}`, String(value));
	setSecret('backup', password);
	setSecret('webdav', davPassword);
	if (made) worked();
	return { problem: '', made };
}
/** About this site's own backups, so these aren't in one. */
const OWN = ['at', 'set', 'error', 'tried'];
export function stopPlan() {
	for (const name of ['to', 'every', 'step', 'days', 'date', 'time', 'from', 'keep', 'url', 'user', 'path', ...OWN]) setSetting(`backup_${name}`, '');
	setSecret('backup', '');
	setSecret('webdav', '');
}

let running: Promise<string> | null = null;
/** Makes one now. Returns what went wrong, or nothing. */
export function backUp(): Promise<string> {
	running ??= (async () => {
		const p = plan();
		if (!p) return '';
		const before = getSetting('backup_error');
		try {
			if (!getSecret('backup')) throw new BackupError('The password for backups can’t be read. Enter it again.');
			await store(p, getSecret('backup'), getSecret('webdav'));
			worked();
			return '';
		} catch (error) {
			const message = inWords(error);
			// Someone may have changed or stopped it in the meantime.
			if (JSON.stringify(plan()) !== JSON.stringify(p)) return message;
			setSetting('backup_error', message);
			setSetting('backup_tried', String(Date.now()));
			if (!before) {
				audit('Arrhouse', `A backup didn’t work: ${message}`);
				void tellAdmins({ kind: 'backups', title: 'A backup didn’t work', body: message, url: '/activity' }, '').catch(() => {});
			}
			return message;
		}
	})().finally(() => (running = null));
	return running;
}

const HOUR = 3_600_000;
/** The first time after this one that the schedule falls on. An hour that the clock skips in spring becomes the next one. */
export function nextAt(after: number, s: Schedule): number {
	const [hour, minute] = s.time.split(':').map(Number);
	const times = daysFrom(s, toDay(dayOf(new Date(after))), 2).map((d) => {
		const day = new Date(d * 24 * HOUR);
		return new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour, minute).getTime();
	});
	return times.find((t) => t > after) ?? Infinity;
}
/** Null without a plan. In the past when one was missed, because the server was off. */
export function nextBackup(now = Date.now()): number | null {
	const p = plan();
	if (!p) return null;
	const last = Math.max(Number(getSetting('backup_at')), Number(getSetting('backup_set')));
	// From when the clock of the server was wrong. It would otherwise wait until then.
	return last > now ? now : nextAt(last, p);
}
/** One that was missed is made as soon as the server is back, once. After a failure it tries again each hour. */
export async function backUpWhenDue(now = Date.now()) {
	const next = nextBackup(now);
	const tried = Number(getSetting('backup_tried'));
	if (next !== null && now >= next && (tried > now || now - tried >= HOUR)) await backUp();
}

// ---- Restoring one: first a look at what is in it, and then the real thing.

let waiting: { by: string; contents: Contents; password: string; until: number } | null = null;
const offered = (user: SessionUser) => (waiting && waiting.by === user.id && waiting.until > Date.now() ? waiting : null);

/** Opens the file and keeps it for ten minutes, in memory only. */
export async function look(user: SessionUser, file: Buffer, password: string): Promise<Summary> {
	waiting = null;
	const contents = await openBackup(file, password);
	const mine = (waiting = { by: user.id, contents, password, until: Date.now() + 10 * 60_000 });
	setTimeout(() => waiting === mine && (waiting = null), 10 * 60_000).unref();
	return summary(contents);
}
export const looked = (user: SessionUser): Summary | null => {
	const o = offered(user);
	return o && summary(o.contents);
};
export const forgetLook = (user: SessionUser) => void (offered(user) && (waiting = null));

/**
 * Replaces everything on this site. What was there is saved first, with the same password, unless the site is new.
 * Then everyone signs in again. The code in the log works too until an admin is back, so nobody is locked out when
 * the ways to sign in from the backup don't work here.
 */
export async function restore(user: SessionUser, isNew: boolean): Promise<string> {
	const o = offered(user);
	if (!o) throw new BackupError('That took too long. Please pick the file again.');
	let kept = '';
	if (!isNew) {
		const now = await makeBackup(o.password, true);
		try {
			kept = saveHere('before-restore-', now, 3);
		} catch (error) {
			console.error('The current state could not be saved:', error instanceof Error ? error.message : error);
			throw new BackupError('What is here now could not be saved first, so nothing was changed. Check that there is room.');
		}
	}
	const owner = isOwner(user.id);
	putBack(o.contents, () => {
		// Who owns this site is up to this site, and not to a file.
		setOwner(owner && o.contents.tables.users?.some((u) => u.id === user.id) ? user.id : '');
		for (const name of OWN) setSetting(`backup_${name}`, '');
		if (o.contents.settings.backup_to) setSetting('backup_at', String(Date.now()));
		reopen();
		audit(user.name, `Restored the backup of ${summary(o.contents).made}`);
	});
	void keepPosters().catch(() => {});
	waiting = null;
	settleOwner();
	announceLocalLogin();
	forgetLibrary();
	for (const id of Object.keys(SERVICES) as ServiceId[]) connectionChanged(id);
	void refreshIcons();
	return kept;
}
