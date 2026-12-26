import type { SessionUser, Watching } from '#lib/types.ts';
import { toCard } from '../cards.js';
import { about } from '../text.js';
import type { Done } from './activity.js';
import { connection } from './connections.js';
import { join, request, ServiceError } from './http.js';
import { api, asks, TICKS } from './jellyfin.js';
import { getItem, sectionsFor } from './media.js';
import { lanAddress, publicAddress } from './places.js';
import { recent } from './recent.js';
import { change, channels, codec, join2, words } from './words.js';

/** Who is watching right now, read from Jellyfin. */

interface Track { Type: string; Index: number; Codec?: string; Channels?: number; Language?: string; VideoRangeType?: string; Width?: number; Height?: number; IsDefault?: boolean; RealFrameRate?: number; BitRate?: number }
interface Session {
	Id: string; UserName?: string; Client?: string; DeviceName?: string; RemoteEndPoint?: string;
	SupportsMediaControl?: boolean; SupportedCommands?: string[];
	NowPlayingItem?: {
		Id?: string; Name: string; Type: string; SeriesId?: string; SeriesName?: string; ParentIndexNumber?: number | null; IndexNumber?: number | null;
		Album?: string; RunTimeTicks?: number; MediaStreams?: Track[];
	};
	PlayState?: { PositionTicks?: number; IsPaused?: boolean; AudioStreamIndex?: number; SubtitleStreamIndex?: number; PlayMethod?: string };
	TranscodingInfo?: { AudioCodec?: string; VideoCodec?: string; IsVideoDirect?: boolean; IsAudioDirect?: boolean; Bitrate?: number; Framerate?: number; CompletionPercentage?: number; Width?: number; Height?: number; AudioChannels?: number; HardwareAccelerationType?: string | null };
}
type Playing = Session & { NowPlayingItem: NonNullable<Session['NowPlayingItem']> };

export const streams = recent(async () => {
	if (!connection('jellyfin')) return [];
	return (await api<Session[]>('/Sessions', { activeWithinSeconds: '900' }, 5000)).filter((s): s is Playing => s.NowPlayingItem !== undefined && s.NowPlayingItem !== null);
}, () => 15);

// ---- In words.

/** Films are often less high than their format, so the width counts too. */
const resolution = (w = 0, h = 0) => (w > 3400 || h > 2000 ? '4K' : w > 1800 || h > 1000 ? '1080p' : w > 1200 || h > 700 ? '720p' : h ? `${h}p` : '');
const range = (type = '') => (type.startsWith('DOVI') ? 'Dolby Vision' : /^(HDR|HLG)/.test(type) ? 'HDR' : '');

/** How far, in percent. Null when there is no end, as with live TV. */
const progress = (s: Playing) => (s.NowPlayingItem.RunTimeTicks ? Math.min(100, Math.max(0, ((s.PlayState?.PositionTicks ?? 0) / s.NowPlayingItem.RunTimeTicks) * 100)) : null);
const converting = (s: Playing) => {
	const t = s.PlayState?.PlayMethod === 'Transcode' ? s.TranscodingInfo : undefined;
	return { t, video: t?.IsVideoDirect === false, audio: t?.IsAudioDirect === false };
};
/** How much faster than the video plays. Zero when that isn't known. */
function speedOf(s: Playing): number {
	const { t, video } = converting(s);
	const rate = s.NowPlayingItem.MediaStreams?.find((m) => m.Type === 'Video')?.RealFrameRate ?? 0;
	return video && t?.Framerate && rate ? t.Framerate / rate : 0;
}

/** What anyone may know is how it plays. Where someone is, and at which address, is for admins only. */
function facts(s: Playing, admin: boolean): Watching['facts'] {
	const { t, ...converts } = converting(s);
	const tracks = s.NowPlayingItem.MediaStreams ?? [];
	const pick = (type: string, index?: number) => tracks.find((m) => m.Type === type && m.Index === index);
	const video = tracks.find((m) => m.Type === 'Video');
	const audio = pick('Audio', s.PlayState?.AudioStreamIndex) ?? tracks.find((m) => m.Type === 'Audio' && m.IsDefault) ?? tracks.find((m) => m.Type === 'Audio');
	const subtitles = pick('Subtitle', s.PlayState?.SubtitleStreamIndex);

	const how = converts.video || converts.audio ? 'Transcoding' : t || s.PlayState?.PlayMethod === 'DirectStream' ? 'Direct stream' : 'Direct play';
	const chip = converts.video && (t?.HardwareAccelerationType && t.HardwareAccelerationType !== 'none' ? 'on the graphics chip' : 'on the processor');
	const speed = speedOf(s);
	const was = {
		video: video ? join2(resolution(video.Width, video.Height), codec(video.Codec), range(video.VideoRangeType)) : '',
		audio: audio ? join2(codec(audio.Codec), channels(audio.Channels)) : ''
	};
	const mbps = (t?.Bitrate || (video?.BitRate ?? 0) + (audio?.BitRate ?? 0)) / 1e6;
	const ip = publicAddress(s.RemoteEndPoint);
	const lan = lanAddress(s.RemoteEndPoint);
	return [
		{ name: 'Playing', value: words(how, chip, speed > 0 && `${speed.toFixed(1)}× speed`) },
		{ name: 'Video', value: converts.video ? change(was.video, join2(resolution(t?.Width, t?.Height), codec(t?.VideoCodec))) : was.video },
		{ name: 'Audio', value: converts.audio ? change(was.audio, join2(codec(t?.AudioCodec), channels(t?.AudioChannels ?? audio?.Channels))) : was.audio },
		{ name: 'Subtitles', value: subtitles ? subtitles.Language || codec(subtitles.Codec) : '' },
		{ name: 'Device', value: words(s.Client) },
		{ name: 'Connection', value: words(admin && (ip ? 'Away from home' : lan && 'At home'), mbps > 0 && `${mbps < 10 ? mbps.toFixed(1) : Math.round(mbps)} Mbps`) },
		// Behind a proxy that Jellyfin wasn't told about, this is the address of that proxy.
		{ name: 'Location', value: !admin ? '' : lan ? `LAN - ${lan}` : ip }
	].filter((f) => f.value);
}

/** Slower than the video plays, and hardly ahead of it, so it will stop to load. */
const struggles = (s: Playing) => {
	const speed = speedOf(s);
	return !s.PlayState?.IsPaused && speed > 0 && speed < 1 && (s.TranscodingInfo?.CompletionPercentage ?? 100) - (progress(s) ?? 0) < 1;
};

/** Not everyone may see every episode of a show, so only admins get to read what an episode is called. */
function nameOf({ NowPlayingItem: i }: Playing, admin = true): string {
	if (i.Type === 'Audio') return i.Album ? `${i.Name}, ${i.Album}` : i.Name;
	if (!i.SeriesName) return i.Name;
	return i.ParentIndexNumber != null && i.IndexNumber != null ? `${i.SeriesName}, season ${i.ParentIndexNumber}, episode ${i.IndexNumber}` : admin ? `${i.SeriesName}, ${i.Name}` : i.SeriesName;
}

export async function watching(user: Pick<SessionUser, 'id' | 'email' | 'role'>): Promise<{ list: Watching[]; error: string }> {
	const admin = user.role === 'admin';
	const answer = await streams.get();
	if (!answer.value?.length) return { list: [], error: admin ? answer.error : '' };
	const { sections } = await sectionsFor(user, true);
	const list = answer.value.flatMap((s): Watching[] => {
		const i = s.NowPlayingItem;
		const item = getItem(i.SeriesId ?? i.Id ?? '', sections);
		// Others only hear of titles that they can see in the library themselves.
		if (!item && !admin) return [];
		const percent = progress(s);
		const left = percent === null ? '' : about((i.RunTimeTicks! - (s.PlayState?.PositionTicks ?? 0)) / TICKS / 60).replace('about ', '');
		return [{
			id: s.Id, title: nameOf(s, admin), poster: item ? toCard(item).poster : '', href: item ? `/title/${item.key}` : '',
			percent: percent === null ? null : Math.round(percent),
			who: admin ? (s.UserName ?? '') : '',
			// People give their devices names, so that is for admins too.
			note: words(admin && (s.DeviceName || s.Client), i.Type === 'TvChannel' && 'live TV', s.PlayState?.IsPaused ? 'paused' : left && `${left} left`),
			// Not every app listens to the server. For those there is nothing to press.
			facts: facts(s, admin), canStop: admin && s.SupportsMediaControl === true, warn: struggles(s) ? 'The server can’t convert this fast enough, so it may stop to load.' : ''
		}];
	});
	return { list, error: answer.error };
}

/** The app that is playing is told to stop. A message shows on its screen first, when it can do that. */
export async function stopStream(id: string, message: string): Promise<Done> {
	const c = connection('jellyfin');
	if (!c) throw new ServiceError('Jellyfin isn’t connected.');
	streams.forget();
	const { value, error } = await streams.get();
	if (!value) throw new ServiceError(error);
	const s = value.find((x) => x.Id === id);
	if (!s) throw new ServiceError('That stream has already ended.');
	if (!s.SupportsMediaControl) throw new ServiceError('That app can’t be stopped from here.');
	const tell = (what: string, body?: object) =>
		request(join(c.url, `/Sessions/${encodeURIComponent(s.Id)}/${what}`), { ...asks(c.key), ...(body && { 'content-type': 'application/json' }) }, 10_000, { method: 'POST', ...(body && { body: JSON.stringify(body) }) });
	try {
		if (message && s.SupportedCommands?.includes('DisplayMessage')) await tell('Message', { Header: 'Playback was stopped', Text: message, TimeoutMs: 15_000 }).catch(() => {});
		await tell('Playing/Stop');
	} finally {
		streams.forget();
	}
	const who = s.UserName || 'someone';
	return { message: `Jellyfin is stopping it for ${who}. That can take a few seconds.`, log: `Stopped ${nameOf(s)} for ${who}` };
}
