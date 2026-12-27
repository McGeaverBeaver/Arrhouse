import type { Capacity } from '#lib/types.ts';
import { connection } from './connections.js';
import { getJson, join, ServiceError } from './http.js';
import { streams } from './plex-streams.js';
import { recent } from './recent.js';

/**
 * How much of the upload at home is free, for people who watch somewhere else. The whole of it is the "Internet upload
 * speed" on Plex's own page about remote access, and each stream takes what Plex sets aside for it. That is close to what
 * really goes out, but not the same. Nothing is guessed: without that speed in Plex there is no answer.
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

/** The numbers behind it are for admins. For others it goes in steps of ten, so one stream doesn't tell whether somebody is at home. */
export async function capacity(admin: boolean): Promise<Capacity | null> {
	if (!connection('plex')) return null;
	const [total, now] = [(await upload.get()).value, (await streams.get()).value];
	if (!total || !now) return null;
	// Plex decides who is away. What is paused doesn't send anything.
	const away = now.map(({ session: s }) => s).filter((s) => s.Player?.state !== 'paused' && (s.Session?.location ? s.Session.location !== 'lan' : !(s.Player?.local === true || Number(s.Player?.local) === 1)));
	const used = away.reduce((sum, s) => sum + (Number(s.Session?.bandwidth) || 0), 0);
	const left = Math.min(100, Math.max(0, Math.round((1 - used / total) * 100)));
	const mbps = (kbps: number) => (kbps > 0 && kbps < 10_000 ? Number((kbps / 1000).toFixed(1)) : Math.round(kbps / 1000));
	return admin ? { left, used: mbps(used), total: mbps(total) } : { left: Math.round(left / 10) * 10 };
}
