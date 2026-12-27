import type { Capacity, PlexLimit } from '#lib/types.ts';
import { connection, mediaServer } from './connections.js';
import { getJson, join, ServiceError } from './http.js';
import { line, look } from './internet.js';
import { streams, takesUpload } from './plex-streams.js';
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
	return now?.filter((s) => takesUpload(s.session)).reduce((sum, { session: s }) => sum + (Number(s.Session?.bandwidth) || 0), 0) ?? null;
}

/** For the form of OPNsense, asked now, because somebody may just have changed it in Plex. */
export async function plexLimit(): Promise<PlexLimit> {
	if (mediaServer() !== 'plex' || !connection('plex')) return { state: 'other' };
	upload.forget();
	const { value } = await upload.get();
	return value === null ? { state: 'unknown' } : value ? { state: 'set', mbps: mbps(value) } : { state: 'none' };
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
	// Without a speed of its own, the whole line is as big as the limit in Plex.
	const whole = home?.total || mine;
	if (used === null || !whole) return null;
	const limits = [{ used, total: mine ? Math.min(mine, whole) : whole }];
	if (home && home.out !== null) limits.push({ used: home.out, total: whole });
	// The one with the least left, so the numbers always belong to the percentage.
	const { at, used: taken, total } = limits.map((l) => ({ ...l, at: Math.min(100, Math.max(0, Math.round((1 - l.used / l.total) * 100))) })).toSorted((a, b) => a.at - b.at)[0];
	const left = !mine && home?.out == null ? null : admin ? at : Math.round(at / 10) * 10;
	return {
		left, ...(home && { live: true }), ...(left === null && home?.error && { down: true }),
		...(admin && left !== null && { used: mbps(taken), total: mbps(total) }),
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
