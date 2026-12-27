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
 * counts, so the two are never added up. Nothing is guessed.
 */
interface Prefs { MediaContainer?: { Setting?: { id?: unknown; value?: unknown }[] } }

/** In kilobits per second, the way Plex keeps it. 0 when nobody filled it in. */
export const upload = recent(async () => {
	const c = connection('plex');
	if (!c) return 0;
	const list = (await getJson<Prefs>(join(c.url, '/:/prefs'), { 'x-plex-token': c.key }, 5000)).MediaContainer?.Setting;
	if (!Array.isArray(list)) throw new ServiceError('It answered in a way we did not expect.');
	const said = Number(list.find((s) => s.id === 'WanTotalMaxUploadRate')?.value ?? 0);
	const total = Number.isFinite(said) && said > 0 ? said : 0;
	known = { url: c.url, total };
	return total;
}, () => 300);
/** The last limit that Plex gave, for when its settings can't be read for a while. That isn't the same as having none. */
let known: { url: string; total: number } | null = null;
const lastLimit = () => (known && known.url === connection('plex')?.url ? known.total : null);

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
	const mine = speed ? (speed.value ?? lastLimit()) : 0;
	// Nobody knows yet whether Plex has a limit, so nothing is said about what is left.
	if (mine === null) return null;
	const home = line();
	const sizes = [mine, home?.total ?? 0].filter(Boolean);
	if (used === null || !sizes.length) return null;
	const all = Math.max(used, home?.out ?? 0);
	// What Plex can still use: the rest of its own limit, or less when the rest of the line is smaller.
	const free = Math.max(0, Math.min(...(mine ? [mine - used] : []), ...(home ? [home.total - all] : [])));
	const at = Math.round((free / Math.min(...sizes)) * 100);
	const left = !mine && home?.out == null ? null : admin ? at : Math.round(at / 10) * 10;
	return {
		left, ...(home && { live: true }), ...(left === null && home?.error && { down: true }),
		...(admin && left !== null && { used: mbps(mine ? used : all), free: mbps(free) }),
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
