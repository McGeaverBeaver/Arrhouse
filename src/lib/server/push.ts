import * as webpush from 'web-push';
import { db, getSecret, getSetting, setSecret, setSetting } from './db.js';
import { stillSignedIn } from './sessions.js';
import { accountFor, allRequests, isReady, requestsStatus, titleDetails } from './services/seerr.js';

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

type Message = { title: string; body: string; url: string };
/** Only to devices where they are still signed in, and still may be. An account can be switched off without them ever coming back. */
export async function tell(userId: string, message: Message, adminsOnly = false) {
	const rows = db.prepare('SELECT endpoint, keys, session FROM pushes WHERE user_id = ?').all(userId) as { endpoint: string; keys: string; session: string }[];
	await Promise.all(rows.map(async (row) => {
		const user = await stillSignedIn(row.session);
		if (user?.id === userId && (!adminsOnly || user.role === 'admin')) await send(row, message);
	}));
}
export async function tellAdmins(message: Message, except: string) {
	const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND id != ?").all(except) as { id: string }[];
	await Promise.all(admins.map((a) => tell(a.id, message, true)));
}

/** Requests that became ready since the last look. The first look only takes note, so old ones stay quiet. */
export function newlyReady() {
	if (requestsStatus().error || !requestsStatus().at) return [];
	const add = db.prepare('INSERT OR IGNORE INTO ready (request_id) VALUES (?)');
	const fresh = allRequests().filter(isReady).filter((r) => add.run(r.id).changes > 0);
	const first = !getSetting('ready_seeded');
	setSetting('ready_seeded', '1');
	return first ? [] : fresh;
}

export async function tellPeople() {
	const fresh = newlyReady();
	if (!fresh.length) return;
	const people = db.prepare('SELECT DISTINCT u.id, u.email FROM users u JOIN pushes p ON p.user_id = u.id JOIN sessions s ON s.id = p.session').all() as { id: string; email: string }[];
	for (const person of people) {
		const account = await accountFor(person).catch(() => null);
		for (const r of fresh.filter((r) => account && r.requestedBy.id === account.id)) {
			const d = await titleDetails(r.type, r.media.tmdbId).catch(() => null);
			const message = { title: d?.title ?? d?.name ?? 'Your request', body: 'It’s ready to watch.', url: `/title/${r.type}-${r.media.tmdbId}` };
			await tell(person.id, message);
		}
	}
}
