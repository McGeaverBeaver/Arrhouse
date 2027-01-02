import { connection } from './connections.js';

/**
 * What Radarr and Sonarr really do about a title. Seerr says "processing" for every season that is marked in Sonarr and has
 * no files, also when Sonarr isn't looking for anything. This goes by the lists that the Library keeps, so nobody is asked
 * about a single title. While Radarr or Sonarr is away, the last answer stays.
 */
type Kind = 'movie' | 'tv';
export interface SeasonAim { n: number; monitored: boolean; have: number; /** Episodes that are out, monitored and missing, and those that are there. */ want: number; total: number; /** When the next one that is monitored comes out. */ next: string }
interface Aimed { id: number; /** At TMDB for a movie, at TheTVDB for a show. */ ids: number; tmdb: number; monitored: boolean; have: number; seasons: SeasonAim[] }
interface Source { /** What is known, and from which address. */ now: () => { list: Map<number, Aimed>; from: string } | null; again: () => void }

const sources = new Map<Kind, Source>();
/** The Library has the lists. */
export const aimsFrom = (kind: Kind, source: Source) => void sources.set(kind, source);

const OFTEN = 3 * 60_000;
const asked = new Map<Kind, number>();

export interface Aim {
	/** Something that is out is being looked for. */ looking: boolean;
	/** The first season that is still to come and will be downloaded then. */ next: { n: number; date: string } | null;
	/** Whether something older is there to ask for. */ older: boolean;
	have: number; season: (n: number) => 'looking' | 'coming' | 'here' | 'off'; dateOf: (n: number) => string;
	/** How many episodes a season has in Sonarr. */ size: (n: number) => number;
}
interface Known { tmdbId: number; tvdbId?: number | null; externalServiceId?: number | null }

/** Null when nobody can say. */
export function aimOf(kind: Kind, media: Known | undefined): Aim | null {
	const source = sources.get(kind);
	const url = connection(kind === 'movie' ? 'radarr' : 'sonarr')?.url;
	if (!source || !url || !media) return null;
	if (Date.now() - (asked.get(kind) ?? 0) > OFTEN) {
		asked.set(kind, Date.now());
		source.again();
	}
	const now = source.now();
	if (!now || now.from !== url) return null;
	const fits = (t: Aimed) => (kind === 'movie' ? t.ids === media.tmdbId : media.tvdbId ? t.ids === media.tvdbId : t.tmdb === media.tmdbId);
	// With another number it was sent to a second Radarr or Sonarr, which isn't connected here.
	const t = media.externalServiceId ? now.list.get(media.externalServiceId) : [...now.list.values()].find(fits);
	if (!t || !fits(t)) return null;
	if (kind === 'movie') return { looking: t.monitored && !t.have, next: null, older: false, have: t.have, season: () => 'off', dateOf: () => '', size: () => 0 };
	const real = t.seasons.filter((s) => s.n > 0);
	const last = Math.max(...real.map((s) => s.n));
	const stands = (s: SeasonAim | undefined) => {
		if (!s) return 'off';
		if (t.monitored && s.want > s.have) return 'looking';
		if (s.have) return 'here';
		// Without a date, a season that has only one episode yet is the one that was announced.
		return t.monitored && s.monitored && (s.next || (s.n === last && s.total <= 1)) ? 'coming' : 'off';
	};
	const coming = real.filter((s) => stands(s) === 'coming').sort((a, b) => a.n - b.n)[0];
	return {
		looking: real.some((s) => stands(s) === 'looking'), next: coming ? { n: coming.n, date: coming.next } : null,
		older: real.some((s) => s.total > 0 && stands(s) === 'off'), have: t.have,
		season: (n) => stands(t.seasons.find((s) => s.n === n)), dateOf: (n) => t.seasons.find((s) => s.n === n)?.next ?? '', size: (n) => t.seasons.find((s) => s.n === n)?.total ?? 0
	};
}
