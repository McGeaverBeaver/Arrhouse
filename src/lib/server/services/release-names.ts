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
export interface Likely { name: string; longer: boolean; known: string; /** The year in it, which is the right one. */ year?: number }

export const plain = (s: string) =>
	s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’`´]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const noThe = (s: string) => s.replace(/^the (?=.)/, '');
const startsWith = (name: string, title: string) => name === title || name.startsWith(`${title} `);

/** Only ever technical, so the name has ended before it. */
const TECH = /^(\d{3,4}[pi]|4k|8k|uhd|hdr|hdr10\w*|sdr|webrip|webdl|hdtv|pdtv|tvrip|bluray|bdrip|brrip|dvdrip|remux|amzn|nf|hmax|dsnp|atvp|hulu|pcok|pmtp|x26[45]|h26[45]|26[45]|hevc|avc|av1|vp9|xvid|divx|aac\d*|ac3|eac3|ddp?\d*|dts\w*|truehd|atmos|flac|10bit|8bit|vostfr|truefrench)$/;
/** Technical at the end of a name, and an ordinary word inside one, as in "Web of Lies" or "Max Power". */
const MAYBE = /^(web|dl|rip|hd|sd|dv|dsr|blu|ray|dvd|max|itv|ip|stan|crav|cr|multi|dual|dubbed|subbed|proper|repack|rerip|real|internal|extended|uncut|uncensored|limited|complete|remastered|unrated|theatrical|imax|directors|cut|opus|x|h|english|german|french|spanish|italian|dutch|nordic|ita|eng|ger|fre|esp|en|de|fr|es|it|nl)$/;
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
	const tech = words.findIndex((w) => TECH.test(w));
	let end = tech < 0 ? words.length : tech;
	while (end && MAYBE.test(words[end - 1])) end--;
	const called = end > 0;
	const names = episodes.map((e) => plain(e.title ?? '')).filter((t) => t && t !== 'tba');
	if (called && names.length && !names.some((t) => startsWith(plain(parts.rest), t))) return null;
	return { name, longer: name !== title, known: title, ...(said && name === said[1] && { year: Number(said[2]) }) };
}

const bare = (s: string) => s.replace(/\bthe /g, '');
/** Whether something else has this name, or as much of it as the title that was expected. */
export function isAnothers(found: Likely, other: string, year?: number): boolean {
	const [, called, itsYear = year] = other.match(/^(.*?)(?: \(((?:19|20)\d\d)\))?$/)!;
	const [name, known, title] = [found.name, found.known, noThe(plain(called))].map(bare);
	if (!title || title.length < known.length || !startsWith(name, title)) return false;
	// One with just the same title from another year is ruled out when the release says the year.
	return title.length > known.length || !found.year || !itsYear || Number(itsYear) === found.year;
}
