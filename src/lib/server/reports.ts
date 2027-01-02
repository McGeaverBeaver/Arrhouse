import type { Report, Right, SessionUser } from '#lib/types.ts';
import { TROUBLES } from '#lib/types.ts';
import { toCard } from './cards.js';
import { audit, db, getSetting, setSetting } from './db.js';
import { text } from './form.js';
import { tell, tellThose } from './push.js';
import { getItem } from './services/media.js';
import { ago } from './text.js';

/** Problems that people report on a title they can watch. Admins get them in Activity, and so does everyone whose role has that right. */

interface Row { id: number; user_id: string; who: string; key: string; title: string; what: string; note: string; season: number | null; episode: number | null; at: number }
/** Enough for anyone who means it, and it keeps the list readable. */
const MOST = 10;
const NOTE = 500;

const open = () => db.prepare('SELECT * FROM reports WHERE done = 0 ORDER BY at').all() as unknown as Row[];
export const reportCount = () => (db.prepare('SELECT COUNT(*) AS n FROM reports WHERE done = 0').get() as { n: number }).n;
export const reportedBy = (userId: string, key: string) => db.prepare('SELECT 1 FROM reports WHERE done = 0 AND user_id = ? AND key = ?').get(userId, key) !== undefined;

const whole = (r: Pick<Row, 'title' | 'season' | 'episode'>) => [r.title, r.season === null ? '' : r.season ? `season ${r.season}` : 'specials', r.episode === null ? '' : `episode ${r.episode}`].filter(Boolean).join(', ');

export function reports(sections: string[]): Report[] {
	return open().map((r) => {
		const item = getItem(r.key, sections);
		return {
			id: r.id, title: whole(r), poster: item ? toCard(item).poster : '', href: item ? `/title/${r.key}` : '', key: item ? r.key : '', kind: item?.type === 'show' ? 'tv' : 'movie',
			reason: `${TROUBLES[r.what as keyof typeof TROUBLES]}${r.note ? `: “${r.note}”` : ''}`, note: `${r.who}, ${ago(r.at)}`,
			...(r.season !== null && { season: r.season }), ...(r.episode !== null && { episode: r.episode })
		};
	});
}

const asideOf = (user: SessionUser) => `reports_aside:${user.id}`;
/** At the top of Home for whoever looks after them: the open ones they haven't put aside, newest first. */
export function alertFor(user: SessionUser, rights: readonly Right[], sections: string[]): { reports: Report[]; total: number } | null {
	if (!rights.includes('reports')) return null;
	const all = reports(sections);
	const seen = Number(getSetting(asideOf(user)) || 0);
	const fresh = all.filter((r) => r.id > seen).reverse();
	return fresh.length ? { reports: fresh, total: all.length } : null;
}
/** Up to the newest one that was on the screen, so one that came in since still shows up. */
export const putAside = (user: SessionUser, id: number) => setSetting(asideOf(user), String(id));

type Said = { ok: boolean; message: string };

export function report(user: SessionUser, key: string, sections: string[], data: FormData): Said {
	const no = (message: string) => ({ ok: false, message });
	// Only a title this person can see, whatever the form says.
	const item = getItem(key, sections);
	if (!item) return no('We couldn’t find that title. It may have been removed.');
	const what = text(data, 'what');
	if (!Object.hasOwn(TROUBLES, what)) return no('Pick what is wrong first.');
	const number = (name: string) => {
		const said = item.type === 'show' ? text(data, name) : '';
		return said === '' ? null : /^\d{1,4}$/.test(said) ? Number(said) : NaN;
	};
	const [season, episode] = [number('season'), number('episode')];
	if (Number.isNaN(season) || Number.isNaN(episode) || (episode !== null && season === null)) return no('Pick the season, and enter the number of the episode.');
	const note = text(data, 'note').replace(/\s+/g, ' ').slice(0, NOTE);
	if (what === 'other' && !note) return no('Tell us in a few words what is wrong.');
	const mine = open().filter((r) => r.user_id === user.id);
	if (mine.some((r) => r.key === key && r.what === what && r.season === season && r.episode === episode)) return no('You already reported this. It’s being looked at.');
	if (mine.length >= MOST) return no('You have reported a lot already. Please wait until some of it is fixed.');
	db.prepare('INSERT INTO reports (user_id, who, key, title, what, note, season, episode, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(user.id, user.name, key, item.title, what, note, season, episode, Date.now());
	// Sending may take a while, and the person doesn't have to wait for it.
	void tellThose('reports', { kind: 'reports', title: whole({ title: item.title, season, episode }), body: `${user.name}: ${TROUBLES[what as keyof typeof TROUBLES]}`, url: '/activity' }, user.id);
	return { ok: true, message: 'Thank you. It was passed on, and someone will look at it.' };
}

/** `fixed` also lets the person know. */
export function closeReport(id: number, fixed: boolean, admin: string): Said {
	const r = open().find((x) => x.id === id);
	if (!r) return { ok: false, message: 'Someone already took care of that one.' };
	db.prepare('UPDATE reports SET done = ? WHERE id = ?').run(Date.now(), id);
	audit(admin, `${fixed ? 'Fixed' : 'Dismissed'} the problem ${r.who} reported with ${whole(r)}`);
	if (fixed) void tell(r.user_id, { kind: 'fixed', title: whole(r), body: 'The problem you reported is fixed.', url: `/title/${r.key}` });
	return { ok: true, message: fixed ? `Done. ${r.who} hears about it if their notifications are on.` : 'Taken off the list.' };
}
