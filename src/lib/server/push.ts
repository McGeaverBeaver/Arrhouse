import * as webpush from 'web-push';
import { db, getSecret, getSetting, setSecret, setSetting } from './db.js';
import type { AlertKind, Right, Role, SessionUser } from '#lib/types.ts';
import { accessOf, rightsFor } from './owner.js';
import { sectionsFor } from './services/media.js';
import { stillSignedIn } from './sessions.js';

/** Only the browsers' own push services, so a made-up subscription can't make the server call elsewhere. */
const SERVICES = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

export function goodEndpoint(value: unknown): value is string {
	const url = typeof value === 'string' && value.length < 2000 ? URL.parse(value) : null;
	return url?.protocol === 'https:' && !url.port && SERVICES.some((s) => s.test(url.hostname));
}

export function publicKey(): string {
	if (!getSetting('push_public') || !getSecret('push')) {
		const keys = webpush.generateVAPIDKeys();
		setSetting('push_public', keys.publicKey);
		setSecret('push', keys.privateKey);
		db.exec('DELETE FROM pushes');
	}
	return getSetting('push_public');
}

export function subscribe(userId: string, session: string, endpoint: string, keys: { p256dh: string; auth: string }) {
	db.prepare('INSERT OR REPLACE INTO pushes (endpoint, user_id, keys, session) VALUES (?, ?, ?, ?)').run(endpoint, userId, JSON.stringify(keys), session);
}
/** After signing in again, this browser's notifications go on. False when they aren't this person's. */
export const resume = (userId: string, session: string, endpoint: string): boolean => db.prepare('UPDATE pushes SET session = ? WHERE endpoint = ? AND user_id = ?').run(session, endpoint, userId).changes > 0;
export const unsubscribe = (userId: string, endpoint: string) => void db.prepare('DELETE FROM pushes WHERE endpoint = ? AND user_id = ?').run(endpoint, userId);

async function send(row: { endpoint: string; keys: string }, message: object) {
	const origin = process.env.ORIGIN ?? '';
	try {
		await webpush.sendNotification({ endpoint: row.endpoint, keys: JSON.parse(row.keys) }, JSON.stringify(message), {
			vapidDetails: { subject: origin.startsWith('https:') ? origin : 'https://localhost', publicKey: publicKey(), privateKey: getSecret('push') },
			TTL: 86_400,
			timeout: 10_000
		});
	} catch (error) {
		const status = error instanceof webpush.WebPushError ? error.statusCode : 0;
		// The browser threw the subscription away.
		if (status === 404 || status === 410) db.prepare('DELETE FROM pushes WHERE endpoint = ?').run(row.endpoint);
		else console.error('A notification could not be sent:', status || (error instanceof Error ? error.message : error));
	}
}

type Message = { kind: AlertKind; title: string; body: string; url: string };
/** These only come once somebody turns them on. */
export const OFF_AT_FIRST: readonly AlertKind[] = ['week'];
/** Each kind can be turned off. */
export function wants(userId: string, kind: AlertKind): boolean {
	const { on } = (db.prepare("SELECT json_extract(nullif(alerts, ''), '$.' || ?) AS \"on\" FROM users WHERE id = ?").get(kind, userId) as { on: number | null } | undefined) ?? { on: null };
	return on === null ? !OFF_AT_FIRST.includes(kind) : on === 1;
}
/** Only to devices where they are still signed in, and still may be. An account can be switched off without them ever coming back. */
export async function tell(userId: string, { kind, ...message }: Message, only?: 'admins' | Right | ((user: SessionUser) => Promise<boolean>)): Promise<void> {
	if (!wants(userId, kind)) return;
	const rows = db.prepare('SELECT endpoint, keys, session FROM pushes WHERE user_id = ?').all(userId) as { endpoint: string; keys: string; session: string }[];
	await Promise.all(rows.map(async (row) => {
		const user = await stillSignedIn(row.session);
		if (user?.id === userId && (!only || (only === 'admins' ? user.role === 'admin' : typeof only === 'function' ? await only(user) : accessOf(user).rights.includes(only)))) await send(row, message);
	}));
}
/** Who would get a message now, as they are allowed today. Nothing when they have no device that is still signed in. With more than one role, the one that may see everything counts. */
export async function listener(userId: string): Promise<SessionUser | null> {
	let found: SessionUser | null = null;
	for (const { session } of db.prepare('SELECT session FROM pushes WHERE user_id = ?').all(userId) as { session: string }[]) {
		const user = await stillSignedIn(session);
		if (user?.id === userId && (!found || user.role === 'admin')) found = user;
	}
	return found;
}
interface Hearer { user: SessionUser; rights: readonly Right[]; /** What they may see of the library. */ sections: () => Promise<string[]> }
/** Asks for each person what there is to say to them, if anything. They can have another role on another device, and then it's asked for both. */
export async function tellEveryone(kind: AlertKind, say: (who: Hearer) => Omit<Message, 'kind'>[] | Promise<Omit<Message, 'kind'>[]>) {
	const rows = db.prepare('SELECT user_id, endpoint, keys, session FROM pushes').all() as { user_id: string; endpoint: string; keys: string; session: string }[];
	const said = new Map<string, Promise<Omit<Message, 'kind'>[]>>();
	for (const row of rows.filter((r) => wants(r.user_id, kind))) {
		const user = await stillSignedIn(row.session);
		if (user?.id !== row.user_id) continue;
		const { rights } = accessOf(user);
		const who = JSON.stringify([user.id, user.role, rights]);
		if (!said.has(who)) said.set(who, (async () => say({ user, rights, sections: async () => (await sectionsFor(user, true)).sections }))().catch((error) => {
			// The others still hear.
			console.error('A notification could not be made:', error instanceof Error ? error.message : error);
			return [];
		}));
		for (const message of await said.get(who)!) await send(row, message);
	}
}
export async function tellAdmins(message: Message, except: string) {
	const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND id != ?").all(except) as { id: string }[];
	await Promise.all(admins.map((a) => tell(a.id, message, 'admins')));
}
/** Someone can have one role with authentik and another on the media server. Which one counts is looked up for each device. */
export const couldHave = (person: { role: Role; plex_role: Role; parts: string }, right: Right) => [person.role, person.plex_role].some((r) => rightsFor(r, person.parts).includes(right));
/** Whether a message of this kind would reach somebody with this right. */
export async function anyoneHears(right: Right, kind: AlertKind, except: string): Promise<boolean> {
	const people = db.prepare('SELECT DISTINCT user_id AS id FROM pushes WHERE user_id != ?').all(except) as { id: string }[];
	const found = await Promise.all(people.filter((p) => wants(p.id, kind)).map((p) => listener(p.id)));
	return found.some((user) => user !== null && accessOf(user).rights.includes(right));
}
/** Everyone who has this right. */
export async function tellThose(right: Right, message: Message, except: string) {
	const people = db.prepare('SELECT DISTINCT u.id, u.role, u.plex_role, u.parts FROM users u JOIN pushes p ON p.user_id = u.id WHERE u.id != ?').all(except) as { id: string; role: Role; plex_role: Role; parts: string }[];
	await Promise.all(people.filter((p) => couldHave(p, right)).map((p) => tell(p.id, message, right)));
}
