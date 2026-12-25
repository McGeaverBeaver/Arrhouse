/** Small pieces for saying how something plays, the same for every server. */

export const words = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ');
const CODECS: Record<string, string> = {
	h264: 'H.264', hevc: 'HEVC', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', vc1: 'VC-1', ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus', truehd: 'TrueHD', dca: 'DTS', 'dca-ma': 'DTS-HD', opus: 'Opus', vorbis: 'Vorbis'
};
export const codec = (name = '') => (name === '*' ? '' : (CODECS[name.toLowerCase()] ?? name.toUpperCase()));
export const channels = (n?: string | number | boolean) => ({ 0: '', 1: 'mono', 2: 'stereo', 6: '5.1', 7: '6.1', 8: '7.1' })[Number(n ?? 0)] ?? `${n} channels`;
export const join2 = (...parts: string[]) => parts.filter(Boolean).join(' ');
export const change = (before: string, after: string) => (before && after && before !== after ? `${before} → ${after}` : after || before);
