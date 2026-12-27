import type { SessionUser, Watching } from '#lib/types.ts';
import { toCard } from '../cards.js';
import { about } from '../text.js';
import { connection } from './connections.js';
import type { Done } from './activity.js';
import { getJson, join, request, ServiceError } from './http.js';
import { lanAddress, placeOf, publicAddress } from './places.js';
import { getItem, sectionsFor } from './media.js';
import { recent } from './recent.js';
import { change, channels, codec, join2, words } from './words.js';

/** Who is watching right now, read from Plex itself. */

/** Plex writes the same field as a number, a text or a yes/no, depending on its version. */
type Loose = string | number | boolean;
interface Track {
	id?: Loose; streamType: Loose; selected?: Loose; codec?: string; channels?: Loose; language?: string;
	colorTrc?: string; DOVIPresent?: Loose;
}
interface Media { id?: Loose; selected?: Loose; videoResolution?: string; Part?: { selected?: Loose; Stream?: Track[] }[] }
interface Session {
	sessionKey: string; ratingKey?: string; grandparentRatingKey?: string;
	type: string; title: string; grandparentTitle?: string; parentIndex?: Loose; index?: Loose; live?: Loose;
	/** Milliseconds. */
	duration?: Loose; viewOffset?: Loose;
	User?: { title?: string };
	Player?: { title?: string; product?: string; platform?: string; state?: string; local?: Loose; relayed?: Loose; address?: string; remotePublicAddress?: string };
	/** Kilobits per second. */
	Session?: { id?: string; bandwidth?: Loose; location?: string };
	Media?: Media[];
	TranscodeSession?: {
		videoDecision?: string; audioDecision?: string; subtitleDecision?: string; throttled?: Loose; complete?: Loose; speed?: Loose;
		sourceVideoCodec?: string; sourceAudioCodec?: string; videoCodec?: string; audioCodec?: string; audioChannels?: Loose; transcodeHwEncoding?: string;
	};
}
interface Answer<T> { MediaContainer: { Metadata?: T[] } }

const yes = (v?: Loose) => v === true || Number(v) === 1;
const chosen = <T extends { selected?: Loose }>(list: T[] = []): T | undefined => list.find((x) => yes(x.selected)) ?? list[0];
const track = (m: Media | undefined, type: number) => chosen(chosen(m?.Part)?.Stream?.filter((s) => Number(s.streamType) === type));

/** While Plex converts, a session describes what comes out. What went in is only in the library, and that doesn't change. */
const originals = new Map<string, Media[]>();
async function originalOf(s: Session): Promise<Media | undefined> {
	const key = s.ratingKey ?? '';
	if (!s.TranscodeSession || !/^\d+$/.test(key)) return undefined;
	const c = connection('plex')!;
	if (!originals.has(key)) {
		const answer = await getJson<Answer<{ Media?: Media[] }>>(join(c.url, `/library/metadata/${key}`), { 'x-plex-token': c.key }, 4000).catch(() => null);
		if (!answer) return undefined;
		if (originals.size > 200) originals.clear();
		originals.set(key, answer.MediaContainer.Metadata?.[0]?.Media ?? []);
	}
	const all = originals.get(key)!;
	return all.find((m) => String(m.id) === String(chosen(s.Media)?.id)) ?? all[0];
}

/** How long an answer about who is watching goes for everyone, in seconds. */
export const STREAMS_FOR = 15;
export const streams = recent(async () => {
	const c = connection('plex');
	if (!c) return [];
	const { MediaContainer } = await getJson<Answer<Session>>(join(c.url, '/status/sessions'), { 'x-plex-token': c.key }, 5000);
	return Promise.all((MediaContainer.Metadata ?? []).map(async (session) => ({ session, original: await originalOf(session) })));
}, () => STREAMS_FOR);
type Stream = { session: Session; original?: Media };

// ---- In words.

const resolution = (r = '') => (/^\d+$/.test(r) ? `${r}p` : /^(4k|8k|sd)$/i.test(r) ? r.toUpperCase() : r);
const range = (t?: Track) => (yes(t?.DOVIPresent) ? 'Dolby Vision' : t?.colorTrc === 'smpte2084' || t?.colorTrc === 'arib-std-b67' ? 'HDR' : '');

/** What anyone may know is how it plays. Where someone is, and at which address, is for admins only. */
const atHome = (s: Session) => (s.Session?.location ? s.Session.location === 'lan' : yes(s.Player?.local));
/** Plex can call a stream remote and still only know an address on this network. Then the address says it all, unless it comes through Plex's relay. */
const lanOnly = (s: Session) => (yes(s.Player?.relayed) || publicAddress(s.Player?.remotePublicAddress, s.Player?.address) ? '' : lanAddress(s.Player?.address, s.Player?.remotePublicAddress));
/** The streams that take from the upload: what's shown as away from home. What is paused doesn't send anything. */
export const takesUpload = (s: Session) => s.Player?.state !== 'paused' && !atHome(s) && !lanOnly(s);

function facts({ session: s, original }: Stream, admin: boolean): Watching['facts'] {
	const t = s.TranscodeSession;
	const now = chosen(s.Media);
	const [video, audio, subtitles] = [track(now, 1), track(now, 2), track(now, 3)];
	const converts = { video: t?.videoDecision === 'transcode', audio: t?.audioDecision === 'transcode' };
	const speed = Number(t?.speed ?? 0);

	const how = !t ? 'Direct play' : converts.video || converts.audio ? 'Transcoding' : 'Direct stream';
	const chip = converts.video && (t?.transcodeHwEncoding && t.transcodeHwEncoding !== 'none' ? 'on the graphics chip' : 'on the processor');
	// Once Plex is far enough ahead it takes a break, and then its speed says nothing.
	const pace = how === 'Transcoding' && !yes(t?.throttled) && !yes(t?.complete) && speed > 0 && `${speed.toFixed(1)}× speed`;

	const [oldVideo, oldAudio] = [track(original, 1), track(original, 2)];
	const picture = join2(resolution(now?.videoResolution), codec(converts.video ? t?.videoCodec : video?.codec), converts.video ? '' : range(video));
	const sound = join2(codec(converts.audio ? t?.audioCodec : audio?.codec), channels((converts.audio && t?.audioChannels) || audio?.channels));
	const was = {
		video: converts.video ? join2(resolution(original?.videoResolution), codec(oldVideo?.codec ?? t?.sourceVideoCodec), range(oldVideo)) : '',
		// The person may have picked another track than the first one, so it is found by its number.
		audio: converts.audio ? sourceSound(original, audio, oldAudio, t?.sourceAudioCodec) : ''
	};
	const mbps = Number(s.Session?.bandwidth ?? 0) / 1000;
	const rate = mbps > 0 && `${mbps < 10 ? mbps.toFixed(1) : Math.round(mbps)} Mbps`;
	const plays = [
		{ name: 'Playing', value: words(how, chip, pace) },
		{ name: 'Video', value: change(was.video, picture) },
		{ name: 'Audio', value: change(was.audio, sound) },
		{ name: 'Subtitles', value: subtitles ? words(subtitles.language || codec(subtitles.codec), t?.subtitleDecision === 'burn' && 'burned into the picture') : '' },
		{ name: 'Device', value: words(s.Player?.product, !s.Player?.product?.includes(s.Player.platform ?? '') && s.Player?.platform) }
	];
	if (!admin) return [...plays, { name: 'Connection', value: words(rate) }].filter((f) => f.value);
	const home = atHome(s);
	const ip = home ? '' : publicAddress(s.Player?.remotePublicAddress, s.Player?.address);
	const place = placeOf(ip);
	const lan = home ? lanAddress(s.Player?.address, s.Player?.remotePublicAddress) : lanOnly(s);
	return [
		...plays,
		{ name: 'Connection', value: words(home ? 'At home' : !lan && 'Away from home', yes(s.Player?.relayed) && 'through Plex Relay', rate), ...(takesUpload(s) && { counted: true }) },
		// Providers often hand out addresses from another town, so the city is never more than a guess.
		{ name: 'Location', value: lan ? `LAN - ${lan}` : words(place && `Near ${place}`, ip) }
	].filter((f) => f.value);
}
function sourceSound(original: Media | undefined, playing: Track | undefined, first: Track | undefined, fallback = ''): string {
	const same = chosen(original?.Part)?.Stream?.find((s) => playing?.id !== undefined && String(s.id) === String(playing.id)) ?? first;
	return join2(codec(same?.codec ?? fallback), same ? channels(same.channels) : '');
}

/** Slower than the video plays, so it will stop to load. */
const struggles = ({ session: { TranscodeSession: t, Player } }: Stream) =>
	Player?.state !== 'paused' && (t?.videoDecision === 'transcode' || t?.audioDecision === 'transcode') && !yes(t.throttled) && !yes(t.complete) && Number(t.speed ?? 0) > 0 && Number(t.speed) < 1;

/** Not everyone may see every episode of a show, so only admins get to read what an episode is called. */
function nameOf(s: Session, admin = true): string {
	if (!s.grandparentTitle) return s.title;
	if (s.type === 'track') return `${s.title}, ${s.grandparentTitle}`;
	return s.parentIndex !== undefined && s.index !== undefined ? `${s.grandparentTitle}, season ${Number(s.parentIndex)}, episode ${Number(s.index)}` : admin ? `${s.grandparentTitle}, ${s.title}` : s.grandparentTitle;
}

export async function watching(user: Pick<SessionUser, 'id' | 'email' | 'role'>): Promise<{ list: Watching[]; error: string }> {
	const admin = user.role === 'admin';
	const answer = await streams.get();
	if (!answer.value?.length) return { list: [], error: admin ? answer.error : '' };
	const { sections } = await sectionsFor(user, true);
	const list = answer.value.flatMap((stream): Watching[] => {
		const s = stream.session;
		const item = getItem(s.grandparentRatingKey ?? '', sections) ?? getItem(s.ratingKey ?? '', sections);
		// Others only hear of titles that they can see in the library themselves.
		if (!item && !admin) return [];
		const [length, at] = [Number(s.duration ?? 0), Number(s.viewOffset ?? 0)];
		const left = length > 0 ? about((length - at) / 60_000).replace('about ', '') : '';
		return [{
			id: s.sessionKey, title: nameOf(s, admin), poster: item ? toCard(item).poster : '', href: item ? `/title/${item.key}` : '',
			percent: length > 0 ? Math.min(100, Math.max(0, Math.round((at / length) * 100))) : null,
			who: admin ? (s.User?.title ?? '') : '',
			// People give their devices names, so that is for admins too.
			note: words(admin && (s.Player?.title || s.Player?.product), yes(s.live) && 'live TV', s.Player?.state === 'paused' ? 'paused' : left && `${left} left`),
			facts: facts(stream, admin), canStop: admin && Boolean(s.Session?.id), warn: struggles(stream) ? 'The server can’t convert this fast enough, so it may stop to load.' : ''
		}];
	});
	return { list, error: answer.error };
}

/** Plex shows the message on the screen of whoever is watching. */
export async function stopStream(id: string, message: string): Promise<Done> {
	const c = connection('plex');
	if (!c) throw new ServiceError('Plex isn’t connected.');
	streams.forget();
	const { value, error } = await streams.get();
	if (!value) throw new ServiceError(error);
	const s = value.find((x) => x.session.sessionKey === id)?.session;
	if (!s?.Session?.id) throw new ServiceError('That stream has already ended.');
	try {
		await request(join(c.url, '/status/sessions/terminate', { sessionId: s.Session.id, ...(message && { reason: message }) }), { 'x-plex-token': c.key }, 10_000);
	} catch (e) {
		if (e instanceof ServiceError && (e.status === 401 || e.status === 403)) throw new ServiceError('Plex refused to stop it. The owner of the server usually needs Plex Pass for this.', e.status);
		throw e;
	} finally {
		streams.forget();
	}
	const who = s.User?.title ?? 'someone';
	return { message: `Plex is stopping it for ${who}. That can take a few seconds.`, log: `Stopped ${nameOf(s)} for ${who}` };
}
