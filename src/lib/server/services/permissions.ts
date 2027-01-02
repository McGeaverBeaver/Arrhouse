import type { Leave, Rules } from '#lib/types.ts';

/**
 * Seerr keeps what a person may do as bits in one number. Each of these exists for everything, for movies and for shows.
 * People can also use Seerr itself, or Plex's watchlist through it, so what is decided here has to hold there too.
 */
const BITS = {
	request: { all: 32, movie: 262_144, tv: 524_288 },
	auto: { all: 128, movie: 256, tv: 512 },
	request4k: { all: 1024, movie: 2048, tv: 4096 },
	auto4k: { all: 32_768, movie: 65_536, tv: 131_072 },
	watchlist: { all: 8_388_608, movie: 16_777_216, tv: 33_554_432 }
} as const;
type What = keyof typeof BITS;
const WHATS = Object.keys(BITS) as What[];
const KINDS = ['movie', 'tv'] as const;
type Kind = (typeof KINDS)[number];
const MINE = WHATS.reduce((all, w) => all | BITS[w].all | BITS[w].movie | BITS[w].tv, 0);

/** Admins and people who manage requests are always approved by Seerr itself, so nothing here can hold them back. */
export const isAboveRules = (permissions: number) => (permissions & (2 | 16)) !== 0;

/** Whether Seerr lets through what this account asks for. */
export const approvesItself = (permissions: number, kind: Kind) => isAboveRules(permissions) || has(permissions, 'auto', kind);

const has = (permissions: number, what: What, kind: Kind) => (permissions & (BITS[what].all | BITS[what][kind])) !== 0;

/** `held` is for when not everything is approved by itself. */
export const ruleOf = (rules: Rules, kind: Kind): { leave: Leave; most: number; held: boolean } =>
	kind === 'movie' ? { leave: rules.movies, most: rules.movieMax, held: rules.movieMax > 0 } : { leave: rules.shows, most: rules.seasonMax, held: rules.seasonMax + rules.showMax > 0 };

/** `before` is what Seerr had before this app changed anything. It still counts for whatever is left to Seerr. */
export function permissionsFor(now: number, before: number, rules: Rules): number {
	const may = (what: What, kind: Kind) => {
		const { leave, held } = ruleOf(rules, kind);
		const had = has(before, what, kind);
		if (leave === 'seerr') return had && !(held && (what === 'auto' || what === 'auto4k'));
		if (what === 'request') return leave !== 'no';
		// With a limit, Seerr has to hold everything back, and this app approves what is within it.
		const freely = leave === 'auto' && !held;
		if (what === 'auto') return freely;
		return had && (what === 'auto4k' ? freely : leave !== 'no');
	};
	return (now & ~MINE) | bitsOf(may);
}
function bitsOf(may: (what: What, kind: Kind) => boolean): number {
	let bits = 0;
	for (const what of WHATS) {
		const kinds = KINDS.filter((k) => may(what, k));
		if (kinds.length === 2) bits |= BITS[what].all;
		else for (const k of kinds) bits |= BITS[what][k];
	}
	return bits;
}
/** What somebody changed in Seerr since this app last set it (`given`) counts as if it had been there before. */
export function followed(before: number, given: number | null, now: number): number {
	if (given === null || ((given ^ now) & MINE) === 0) return before;
	return (now & ~MINE) | bitsOf((what, kind) => has(has(given, what, kind) === has(now, what, kind) ? before : now, what, kind));
}
export const givenBack = (now: number, before: number) => (now & ~MINE) | (before & MINE);
