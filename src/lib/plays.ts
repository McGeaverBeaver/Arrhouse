/**
 * What a device can show and play, as far as its browser tells. Apps on the same device often play more, and nothing
 * here knows about a receiver or soundbar. So what a browser doesn't say is left out, instead of called missing.
 */

export interface Fact { name: string; value: string }
/** Everything there can be, in this order. The server takes nothing else. */
export const FACTS = [
	'Browser', 'Screen', 'HDR screen', 'Network',
	'H.264', 'HEVC (H.265)', 'HEVC 10-bit', 'AV1', 'VP9', 'HDR10', 'Dolby Vision',
	'AAC', 'Dolby Digital', 'Dolby Digital Plus', 'FLAC', 'Opus', 'DTS', 'Dolby TrueHD'
] as const;
type Name = (typeof FACTS)[number];
const NO = 'Not in this browser';

/** One line for everybody. Most 4K files are HEVC with 10 bits. */
export function inShort(facts: Fact[]): string {
	const of = (name: Name) => facts.find((f) => f.name === name)?.value ?? '';
	if (!of('H.264') && !of('HEVC 10-bit')) return '';
	if (!of('HEVC 10-bit').startsWith('4K')) return 'This browser plays HD movies. The usual kind of 4K (HEVC) needs the app, or gets converted first.';
	return `This browser can play 4K${of('HDR10').startsWith('Yes') && of('HDR screen') === 'Yes' ? ' with HDR' : ''}.`;
}

/** "Chrome 159 on Windows". */
export function browserOf(agent: string): string {
	const [, name, version] = [
		[/\b(Edg)(?:A|iOS)?\/(\d+)/, 'Edge'], [/\b(OPR)\/(\d+)/, 'Opera'], [/(SamsungBrowser)\/(\d+)/, 'Samsung Internet'], [/(Firefox|FxiOS)\/(\d+)/, 'Firefox'],
		[/(Chrome|CriOS)\/(\d+)/, 'Chrome'], [/(Version)\/([\d.]+).*Safari/, 'Safari']
	].map(([rule, called]) => { const m = agent.match(rule as RegExp); return m && ['', called as string, m[2]]; }).find(Boolean) ?? ['', 'Another browser', ''];
	const on = ([[/Android/, 'Android'], [/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Windows/, 'Windows'], [/CrOS/, 'ChromeOS'], [/Macintosh/, 'Mac'], [/Tizen/, 'Samsung TV'], [/Web0S|webOS/i, 'LG TV'], [/Linux/, 'Linux']] as const).find(([rule]) => rule.test(agent))?.[1];
	return [name, version].filter(Boolean).join(' ') + (on ? ` on ${on}` : '');
}

/** For HD and for 4K, because both the profile and the level are in there. */
const VIDEO: [Name, string, string][] = [
	['H.264', 'video/mp4; codecs="avc1.640028"', 'video/mp4; codecs="avc1.640033"'],
	['HEVC (H.265)', 'video/mp4; codecs="hvc1.1.6.L120.90"', 'video/mp4; codecs="hvc1.1.6.L150.90"'],
	['HEVC 10-bit', 'video/mp4; codecs="hvc1.2.4.L120.90"', 'video/mp4; codecs="hvc1.2.4.L150.90"'],
	['AV1', 'video/mp4; codecs="av01.0.08M.08"', 'video/mp4; codecs="av01.0.12M.10"'],
	['VP9', 'video/webm; codecs="vp09.00.40.08"', 'video/webm; codecs="vp09.00.50.08"'],
	['Dolby Vision', 'video/mp4; codecs="dvh1.05.03"', 'video/mp4; codecs="dvh1.05.06"']
];
/** The last one is whether a no can be said as well. DTS and TrueHD go straight on to a receiver, which no browser knows about. */
const AUDIO: [Name, string, string, boolean][] = [
	['AAC', 'audio/mp4; codecs="mp4a.40.2"', '2', true], ['Dolby Digital', 'audio/mp4; codecs="ac-3"', '6', true], ['Dolby Digital Plus', 'audio/mp4; codecs="ec-3"', '6', true],
	['FLAC', 'audio/mp4; codecs="flac"', '2', true], ['Opus', 'audio/mp4; codecs="opus"', '2', true], ['DTS', 'audio/mp4; codecs="dtsc"', '6', false], ['Dolby TrueHD', 'audio/mp4; codecs="mlpa"', '6', false]
];

type Answer = { supported: boolean; smooth: boolean; powerEfficient: boolean };
/** Asks in both ways a file can be played. Undefined when the browser can't tell. */
async function able(part: { video?: VideoConfiguration; audio?: AudioConfiguration }): Promise<Answer | undefined> {
	const type = (part.video ?? part.audio)!.contentType;
	const all = navigator.mediaCapabilities
		? await Promise.all((['file', 'media-source'] as const).map((kind) => Promise.race([navigator.mediaCapabilities.decodingInfo({ type: kind, ...part }), new Promise<undefined>((done) => setTimeout(done, 1500))]).catch(() => undefined)))
		: [];
	const yes = all.filter((a) => a?.supported);
	const best = yes.find((a) => a!.smooth && a!.powerEfficient) ?? yes.find((a) => a!.smooth) ?? yes[0];
	if (best) return best;
	// The older question, for browsers without the newer one.
	const old = document.createElement(part.video ? 'video' : 'audio').canPlayType(type) !== '';
	return all.some(Boolean) || !navigator.mediaCapabilities ? { supported: old, smooth: old, powerEfficient: true } : old ? { supported: true, smooth: true, powerEfficient: true } : undefined;
}

export async function factsOf(): Promise<Fact[]> {
	const facts = new Map<Name, string>([['Browser', browserOf(navigator.userAgent)]]);
	const say = (name: Name, value: string | undefined) => value && facts.set(name, value);

	const [long, short] = [screen.width, screen.height].map((n) => Math.round(n * devicePixelRatio)).sort((a, b) => b - a);
	say('Screen', `${long} × ${short}`);
	const high = ['dynamic-range', 'video-dynamic-range'].filter((f) => matchMedia(`(${f}: standard)`).matches);
	if (high.length) say('HDR screen', high.some((f) => matchMedia(`(${f}: high)`).matches) ? 'Yes' : 'No');
	const net = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection;
	say('Network', [{ wifi: 'Wi-Fi', cellular: 'Mobile data', ethernet: 'Cable' }[net?.type ?? ''], net?.saveData && 'data saver on'].filter(Boolean).join(', '));

	const hd = { width: 1920, height: 1080, bitrate: 10_000_000, framerate: 24 };
	const uhd = { width: 3840, height: 2160, bitrate: 40_000_000, framerate: 24 };
	const how = (size: string, a: Answer) => size + (!a.smooth ? ', may stutter' : !a.powerEfficient ? ', on the processor' : '');
	await Promise.all([
		...VIDEO.map(async ([name, small, large]) => {
			const [one, two] = await Promise.all([able({ video: { contentType: small, ...hd } }), able({ video: { contentType: large, ...uhd } })]);
			say(name, two?.supported ? how('4K', two) : one?.supported ? how('HD', one) : one && NO);
		}),
		...AUDIO.map(async ([name, contentType, channels, sure]) => {
			const a = await able({ audio: { contentType, channels, bitrate: 640_000, samplerate: 48_000 } });
			say(name, a?.supported ? 'Yes' : a && sure ? NO : undefined);
		}),
		(async () => {
			// Only a browser that knows what HDR is can say no to it. The others skip the parts they don't know, or refuse the question.
			if (!('mediaCapabilities' in navigator)) return;
			const hdr = { colorGamut: 'rec2020', transferFunction: 'pq', hdrMetadataType: 'smpteSt2086' } as const;
			const said = await Promise.all([VIDEO[2][2], VIDEO[3][2]].map((contentType) => navigator.mediaCapabilities.decodingInfo({ type: 'media-source', video: { contentType, ...uhd, ...hdr } }).catch(() => undefined)));
			if (said.some(Boolean)) say('HDR10', said.some((a) => a?.supported) ? 'Yes' : NO);
		})()
	]);
	return FACTS.filter((name) => facts.has(name)).map((name) => ({ name, value: facts.get(name)! }));
}

/** What a browser sent, as far as it makes sense. */
export function goodFacts(v: unknown): Fact[] {
	if (!Array.isArray(v)) return [];
	return FACTS.flatMap((name) => {
		const value: unknown = v.find((f) => f?.name === name)?.value;
		return typeof value === 'string' && value !== '' ? [{ name, value: value.slice(0, 60) }] : [];
	});
}
