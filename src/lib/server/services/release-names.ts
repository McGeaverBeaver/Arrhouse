/**
 * Whether a release that Sonarr or Radarr stopped at its name is most likely the right one after all. It goes by the name
 * alone, so it never says more than "looks like", and any doubt counts as no.
 */
export interface Expected {
	/** Every name Sonarr or Radarr knows it by, its own first. */
	titles: string[];
	year?: number;
	/** Another year it may go by. */
	year2?: number;
	/** Empty for a movie. */
	episodes: { season: number; episode: number; title?: string }[];
}
/** `name` is what it calls itself, for finding out whether something else has that name. */
export interface Likely { name: string; longer: boolean; known: string }

export const plain = (s: string) =>
	s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’`´]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const noThe = (s: string) => s.replace(/^the (?=.)/, '');
const startsWith = (name: string, title: string) => name === title || name.startsWith(`${title} `);

/** Where the name ends and the technical part begins. */
const TECH = /^(\d{3,4}[pi]|4k|8k|uhd|hd|sd|sdr|hdr|hdr10|dv|web|webrip|webdl|dl|rip|hdtv|pdtv|dsr|tvrip|bluray|blu|ray|bdrip|brrip|dvd|dvdrip|remux|amzn|nf|hmax|max|dsnp|atvp|hulu|pcok|pmtp|itv|ip|stan|crav|cr|multi|dual|dubbed|subbed|proper|repack|rerip|real|internal|extended|uncut|uncensored|limited|complete|remastered|unrated|theatrical|imax|directors|x26[45]|h26[45]|x|h|26[45]|hevc|avc|av1|vp9|xvid|divx|aac\w*|ac3|eac3|dd\w*|dts\w*|truehd|atmos|flac|opus|10bit|8bit|english|german|french|spanish|italian|dutch|nordic|vostfr|truefrench|ita|eng|ger|fre|esp|en|de|fr|es|it|nl)$/;
/** Words that make it another one with a similar name: a version from another country, or a sequel. */
const OTHER = /^(us|uk|au|nz|ca|usa|\d+|ii|iii|iv|v|vi|vii|viii|ix|x|part|chapter|volume|vol)$/;

function split(release: string, episodes: Expected['episodes']): { name: string; rest: string } | null {
	const all = plain(release);
	if (!episodes.length) {
		const words = all.split(' ');
		const tech = words.findIndex((w, i) => i > 0 && /^(\d{3,4}p|4k|uhd|web|webrip|webdl|hdtv|bluray|bdrip|brrip|dvdrip|remux)$/.test(w));
		// The last year before it, because a title can have one too.
		const m = words.slice(0, tech < 0 ? undefined : tech).join(' ').match(/^(.+ (?:19|20)\d\d)(?= |$)/);
		return m && { name: m[1], rest: '' };
	}
	const m = all.match(/^(.+?) s(\d{1,3}) ?((?:e\d{1,4} ?)+)(.*)$/);
	if (!m) return null;
	const numbers = [...m[3].matchAll(/\d+/g)].map((n) => Number(n[0]));
	const wanted = episodes.map((e) => e.episode).sort((a, b) => a - b);
	if (episodes.some((e) => e.season !== Number(m[2])) || numbers.length !== wanted.length || numbers.sort((a, b) => a - b).some((n, i) => n !== wanted[i])) return null;
	const rest = m[4].trim();
	// "E01-03" leaves a bare number, and then it isn't clear which episodes there are.
	return /^\d{1,2}( |$)/.test(rest) ? null : { name: m[1], rest };
}

export function likely(release: string, { titles, year, year2, episodes }: Expected): Likely | null {
	const parts = split(release, episodes);
	if (!parts) return null;
	const known = titles.map((t) => noThe(plain(t))).filter(Boolean).sort((a, b) => b.length - a.length);
	let name = noThe(parts.name);
	const said = name.match(/^(.+) ((?:19|20)\d\d)$/);
	if (said && !known.includes(name)) {
		if (Number(said[2]) !== year && Number(said[2]) !== year2) return null;
		name = said[1];
	} else if (!episodes.length) return null;
	const title = known.find((t) => startsWith(name, t));
	if (!title || name.slice(title.length).split(' ').some((w) => OTHER.test(w))) return null;

	// An episode name in the release has to be the one it should have.
	const words = parts.rest.split(' ').filter(Boolean);
	const end = words.findIndex((w) => TECH.test(w));
	const called = words.slice(0, end < 0 ? undefined : end).join(' ');
	const names = episodes.map((e) => plain(e.title ?? '')).filter((t) => t && t !== 'tba');
	if (called && names.length && !names.some((t) => startsWith(plain(parts.rest), t))) return null;
	return { name, longer: name !== title, known: title };
}

/** Whether something else has this name, or most of it. */
export const isAnothers = ({ name, known }: Likely, other: string) => {
	const title = noThe(plain(other.replace(/ \((?:19|20)\d\d\)$/, '')));
	return title.length > known.length && startsWith(name, title);
};
