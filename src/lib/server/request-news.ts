import { atomically, db, getSetting, setSetting } from './db.js';
import { couldHave, tell, wants } from './push.js';
import { approvedOnly, decidedBy, nameOf, partOf, seasonNames } from './requests.js';
import { newlyReady } from './landing.js';
import { connection, serverName } from './services/connections.js';
import { accountFor, allRequests, isDeclined, isPending, isReady, requestsStatus, titleDetails, type Request } from './services/seerr.js';

/**
 * Notifications about requests: to whoever may approve them when one waits, and to the person who asked when it is approved,
 * declined or ready. It goes by what is in Seerr, so it doesn't matter where someone approved it, and everything is
 * written down before it is sent, so nobody hears the same thing twice.
 */

type News = 'waiting' | 'approved' | 'declined';
const stateOf = (r: Request): News => (isPending(r) ? 'waiting' : isDeclined(r) ? 'declined' : 'approved');

/** What changed for the others. Another Seerr has its own numbers, so then it starts again. */
function newlyDecided(): { r: Request; news: News }[] {
	const seerr = connection('seerr')?.url ?? '';
	const first = getSetting('news_from') !== seerr;
	if (first) {
		db.exec('DELETE FROM news');
		setSetting('news_from', seerr);
	}
	const known = db.prepare('SELECT 1 FROM news WHERE request_id = ? LIMIT 1');
	const add = db.prepare('INSERT OR IGNORE INTO news (request_id, what) VALUES (?, ?)');
	return allRequests().flatMap((r) => {
		const news = stateOf(r);
		const seen = known.get(r.id) !== undefined;
		if (!add.run(r.id, news).changes || first) return [];
		// One that is there for the first time and doesn't wait was approved right away, and whoever asked was told so.
		if (news === 'waiting' ? seen : !seen) return [];
		// Then that is the news.
		return news === 'approved' && isReady(r) ? [] : [{ r, news }];
	});
}

/** Whoever turned notifications on. */
const subscribers = () =>
	db.prepare('SELECT DISTINCT u.id, u.email, u.role, u.plex_role, u.parts FROM users u JOIN pushes p ON p.user_id = u.id JOIN sessions s ON s.id = p.session').all() as { id: string; email: string; role: string; plex_role: string; parts: string }[];

/** When somebody heard that a title is ready, so a bell doesn't say the same again. */
const told = new Map<string, number>();
export const justTold = (user: string, kind: string, tmdb: number) => Date.now() - (told.get(`${user} ${kind} ${tmdb}`) ?? 0) < 30 * 60_000;

/** With more at once, such as after Seerr was away, one message says how many. */
const MOST = 3;

export async function tellAboutRequests() {
	const { at, error, current } = requestsStatus();
	if (error || !at || !current) return;
	let decided: { r: Request; news: News }[] = [];
	atomically(() => (decided = newlyDecided()));
	const ready = await newlyReady();
	if (!ready.length && !decided.length) return;
	const people = subscribers();
	const about = async (r: Request) => {
		const d = await titleDetails(r.type, r.media.tmdbId).catch(() => null);
		return { title: d?.title ?? d?.name ?? (r.type === 'movie' ? 'A movie' : 'A show'), url: `/title/${r.type}-${r.media.tmdbId}` };
	};
	for (const person of people) {
		const account = await accountFor(person).catch(() => null);
		const mine = (r: Request) => account !== null && r.requestedBy.id === account.id;
		for (const { r, here } of ready.filter(({ r }) => mine(r))) {
			if (here && wants(person.id, 'ready')) told.set(`${person.id} ${r.type} ${r.media.tmdbId}`, Date.now());
			await tell(person.id, { kind: 'ready', ...(await about(r)), body: here ? 'It’s ready to watch.' : `It’s downloaded, but not in ${serverName()} yet.` });
		}
		for (const { r, news } of decided) {
			if (news === 'waiting' || !mine(r) || decidedBy.get(r.id) === person.id) continue;
			const some = approvedOnly.get(r.id);
			await tell(person.id, { kind: 'decided', ...(await about(r)), body: news === 'declined' ? 'Your request was declined.' : some ? `${seasonNames(some)} ${some.length > 1 || !some[0] ? 'were' : 'was'} approved. You can ask for the others later.` : 'Your request was approved. You’ll hear when it’s ready to watch.' });
		}
		if (!couldHave(person, 'requests')) continue;
		const waiting = decided.filter(({ r, news }) => news === 'waiting' && !mine(r)).map(({ r }) => r);
		if (waiting.length > MOST) await tell(person.id, { kind: 'requests', title: `${waiting.length} new requests`, body: 'They wait for approval.', url: '/requests' }, 'requests');
		else for (const r of waiting) {
			const which = partOf(r);
			await tell(person.id, { kind: 'requests', title: (await about(r)).title, body: `${nameOf(r)} asked for ${which ? which.replace(/^S/, 's') : 'it'}. It’s waiting for your approval.`, url: '/requests' }, 'requests');
		}
	}
	for (const { r } of decided) for (const kept of [decidedBy, approvedOnly]) kept.delete(r.id);
}

/** The accounts of those who turned notifications on. */
export async function listeners(): Promise<Set<number>> {
	const found = await Promise.all(subscribers().map((p) => accountFor(p).catch(() => null)));
	return new Set(found.flatMap((a) => a?.id ?? []));
}
/** Somebody else stopped what was on its way for them. The request is gone by now, so nothing else says so. */
export async function tellCancelled(list: Request[], title: string, except: string) {
	const accounts = new Set(list.map((r) => r.requestedBy.id));
	for (const person of subscribers()) {
		const account = await accountFor(person).catch(() => null);
		if (account && accounts.has(account.id) && person.id !== except) await tell(person.id, { kind: 'decided', title, body: 'Your request was cancelled.', url: `/title/${list[0].type}-${list[0].media.tmdbId}` });
	}
}
