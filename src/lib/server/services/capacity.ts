import type { Capacity } from '#lib/types.ts';
import { connection, mediaServer } from './connections.js';
import { getJson, join, ServiceError } from './http.js';
import { line, look } from './internet.js';
import { streams } from './plex-streams.js';
import { recent, seconds } from './recent.js';

/**
 * How much of the upload at home is free, for people who watch somewhere else. Plex knows its own share: the "Internet
 * upload speed" on its page about remote access, and what it sets aside for each stream. That is steady, and close to the
 * most a stream takes. Everything else at home only counts when OPNsense is connected. Plex is part of what OPNsense
 * counts, so the two are never added up: the one that leaves the least decides. Nothing is guessed.
 */
interface Prefs { MediaContainer?: { Setting?: { id?: unknown; value?: unknown }[] } }

/** In kilobits per second, the way Plex keeps it. 0 when nobody filled it in. */
export const upload = recent(async () => {
	const c = connection('plex');
	if (!c) return 0;
	const list = (await getJson<Prefs>(join(c.url, '/:/prefs'), { 'x-plex-token': c.key }, 5000)).MediaContainer?.Setting;
	if (!Array.isArray(list)) throw new ServiceError('It answered in a way we did not expect.');
	const total = Number(list.find((s) => s.id === 'WanTotalMaxUploadRate')?.value ?? 0);
	return Number.isFinite(total) && total > 0 ? total : 0;
}, () => 300);

/** What Plex set aside for streams away from home, or null when it can't be read. */
async function setAside(): Promise<number | null> {
	const now = (await streams.get()).value;
	// Plex decides who is away. What is paused doesn't send anything.
	const away = now?.map(({ session: s }) => s).filter((s) => s.Player?.state !== 'paused' && (s.Session?.location ? s.Session.location !== 'lan' : !(s.Player?.local === true || Number(s.Player?.local) === 1)));
	return away?.reduce((sum, s) => sum + (Number(s.Session?.bandwidth) || 0), 0) ?? null;
}

const mbps = (kbps: number) => (kbps > 0 && kbps < 10_000 ? Number((kbps / 1000).toFixed(1)) : Math.round(kbps / 1000));

/**
 * From what is known already. The numbers are for admins, and others get steps of ten. That is
 * coarse, not secret: on a slow line one big stream still moves it, and that tells somebody is watching away from home, but never who.
 */
export async function capacity(admin: boolean): Promise<Capacity | null> {
	const plex = mediaServer() === 'plex' && connection('plex') !== null;
	const [speed, used] = plex ? await Promise.all([upload.get(), setAside()]) : [null, 0];
	const [mine, home] = [speed?.value || 0, line()];
	if (used === null || (!mine && (!home || home.error))) return null;
	const total = mine && home ? Math.min(mine, home.total) : mine || home!.total;
	const out = home?.out ?? null;
	const free = Math.min(total - used, out === null ? Infinity : home!.total - out);
	const exact = Math.min(100, Math.max(0, Math.round((free / total) * 100)));
	const left = !mine && out === null ? null : admin ? exact : Math.round(exact / 10) * 10;
	return {
		left, ...(home && { live: true }),
		...(admin && plex && { used: mbps(used), total: mbps(total) }),
		...(admin && out !== null && { home: { used: mbps(out), total: mbps(home!.total) } }),
		...(admin && home?.error && { warn: `OPNsense can’t be read. ${home.error}` })
	};
}

let asked = 0;
/** For an open gauge. A press looks again right away, at most once in ten seconds for everybody together. */
export async function freshCapacity(admin: boolean, pressed: boolean) {
	if (pressed && Date.now() - asked > seconds(10)) {
		asked = Date.now();
		streams.forget();
	}
	await look(pressed);
	return capacity(admin);
}
