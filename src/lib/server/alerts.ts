import type { AlertKind, AlertRow } from '#lib/types.ts';
import { db } from './db.js';
import { queueOf } from '#lib/rights.ts';
import { plan } from './backups.js';
import { OFF_AT_FIRST } from './push.js';
import { connection } from './services/connections.js';
import { mediaReady } from './services/media.js';
import { seerrReady } from './services/seerr.js';

/** The notifications somebody can get, in the order of the list in Settings. Most of them are on until someone turns one off. */
const KINDS: { kind: AlertKind; name: string; site: boolean; when: (l: Pick<App.Locals, 'user' | 'rights'>) => boolean }[] = [
	{ kind: 'decided', name: 'Approved or declined', site: false, when: () => seerrReady() },
	{ kind: 'ready', name: 'Ready to watch', site: false, when: () => seerrReady() },
	{ kind: 'recordings', name: 'Recordings', site: false, when: ({ rights }) => seerrReady() && connection('opendvr') !== null && !rights.includes('tv') },
	{ kind: 'fixed', name: 'Reported problem fixed', site: false, when: () => mediaReady() },
	{ kind: 'follows', name: 'What I follow', site: false, when: () => mediaReady() },
	{ kind: 'week', name: 'New this week', site: false, when: () => mediaReady() },
	{ kind: 'requests', name: 'New requests', site: true, when: ({ rights }) => rights.includes('requests') && seerrReady() },
	{ kind: 'tv', name: 'New recording requests', site: true, when: ({ rights }) => rights.includes('tv') && connection('opendvr') !== null && seerrReady() },
	{ kind: 'reports', name: 'Reported problems', site: true, when: ({ rights }) => rights.includes('reports') },
	{ kind: 'stuck', name: 'Stuck downloads', site: true, when: ({ user, rights }) => queueOf(user?.role === 'admin', rights).some((arr) => connection(arr)) },
	{ kind: 'failed', name: 'Failed recordings', site: true, when: ({ rights }) => rights.includes('tv') && connection('opendvr') !== null },
	{ kind: 'disk', name: 'Disk almost full', site: true, when: ({ user }) => user?.role === 'admin' && (connection('sonarr') ?? connection('radarr')) !== null },
	{ kind: 'backups', name: 'Failed backups', site: true, when: ({ user }) => user?.role === 'admin' && plan() !== null }
];

export function chosen(user: string): Partial<Record<AlertKind, boolean>> {
	const { alerts = '' } = (db.prepare('SELECT alerts FROM users WHERE id = ?').get(user) as { alerts: string } | undefined) ?? {};
	return alerts ? JSON.parse(alerts) : {};
}
/** Only what this person can get at all. */
export function alertsFor(locals: Pick<App.Locals, 'user' | 'rights'>): AlertRow[] {
	const mine = chosen(locals.user!.id);
	return KINDS.filter((k) => k.when(locals)).map(({ kind, name, site }) => ({ kind, name, site, on: mine[kind] ?? !OFF_AT_FIRST.includes(kind) }));
}
export function setAlert(user: string, kind: string, on: boolean): boolean {
	const known = KINDS.find((k) => k.kind === kind);
	if (!known) return false;
	return db.prepare('UPDATE users SET alerts = ? WHERE id = ?').run(JSON.stringify({ ...chosen(user), [known.kind]: on }), user).changes > 0;
}
