import { error } from '@sveltejs/kit';
import type { Found, SessionUser } from '#lib/types.ts';
import { fitsThem } from './foryou.js';
import { fromLibrary, fromTitle, together, type Asker } from './requests.js';
import { byStudio, findNumbers, type Item } from './services/media.js';
import { isHere, personOf, seerrReady, studioOf, titlesLike, type Credit, type Kind, type Person, type Title } from './services/seerr.js';

/** The pages of people and studios: what the server has of them, what is popular, and what else somebody may like. */
const ROW = 20;
const MOST_HERE = 60;

/** The keys of titles that somebody made, and isn't in. */
type By = Set<string>;
export interface About { name: string; line: string; bio: string; photo: string; ready: Found[]; popular: Found[]; by: By; /** Asks for more, so only for a page that shows it. */ like: () => Promise<Found[]> }

const later = () => error(502, 'We can’t look that up right now. Please try again in a few minutes.');
const slug = (t: Title) => `${t.kind}-${t.id}`;

function here(titles: Title[], sections: string[]): Map<string, Item> {
	const numbers = (kind: Kind) => new Set(titles.filter((t) => t.kind === kind).map((t) => t.id));
	return new Map((['movie', 'tv'] as const).flatMap((kind) => [...findNumbers(kind === 'tv' ? 'show' : 'movie', numbers(kind), sections)].map(([id, item]) => [`${kind}-${id}`, item] as const)));
}

/** What the server doesn't have, in any library. Looking for one takes a moment, so it stops at a row full. */
function missing(titles: Title[], own: Map<string, Item>, asker: Asker, sections: string[]): Found[] {
	const found: Found[] = [];
	for (const t of titles) if (t.date && !own.has(slug(t)) && !isHere(t) && found.push(fromTitle(t, asker, sections)) === ROW) break;
	return found;
}

/** What TMDB suggests to people who like the best known of these, in the languages this person watches. */
async function alike(user: SessionUser, asker: Asker, sections: string[], best: Title[], known: Set<string>): Promise<Found[]> {
	const seeds = best.slice(0, 6);
	const [lists, fits] = await Promise.all([Promise.allSettled(seeds.map((t) => titlesLike(t.kind, t.id))), fitsThem(user, asker)]);
	const scores = new Map<string, { t: Title; score: number }>();
	lists.forEach((l, i) => l.status === 'fulfilled' && l.value.forEach((t, rank) => {
		if (known.has(slug(t)) || t.votes < 40 || t.rating < 6 || !t.date || !fits(t)) return;
		const one = scores.get(slug(t)) ?? { t, score: 0 };
		one.score += (1 - i / 12) * (1 - rank / 30);
		scores.set(slug(t), one);
	}));
	const titles = [...scores.values()].sort((a, b) => b.score - a.score).map((s) => s.t);
	const own = here(titles, sections);
	// Nobody hears of what is there but not shared with them.
	const found: Found[] = [];
	for (const t of titles) if ((own.has(slug(t)) || !isHere(t)) && found.push(fromTitle(t, asker, sections)) === ROW) break;
	return found;
}

// ---- People.

const FIELDS: Record<string, string> = { Acting: 'Actor', Directing: 'Director', Production: 'Producer', Writing: 'Writer', Creator: 'Creator', Sound: 'Composer', Camera: 'Cinematographer', Editing: 'Editor' };
function whatTheyDo(field: string, credits: Credit[]): string {
	const jobs = [FIELDS[field] ?? field];
	if (field !== 'Directing' && credits.some((c) => c.jobs.includes('Director'))) jobs.push('Director');
	if (field !== 'Acting' && jobs.length < 2 && credits.filter((c) => c.part && !c.guest).length > 4) jobs.push('Actor');
	return together(jobs.filter(Boolean));
}
function lineOf(p: Person): string {
	const [born, died] = [p.born.slice(0, 4), p.died.slice(0, 4)];
	return [whatTheyDo(p.field, p.credits), born && died ? `${born} to ${died}` : born && `Born ${born}`].filter(Boolean).join(' · ');
}
/** Known by many people, and what is new counts for more. */
function weight({ title: t }: Credit): number {
	const age = new Date().getFullYear() - Number(t.year || 0);
	return t.votes * (age <= 1 ? 4 : age <= 4 ? 2 : 1);
}

export async function person(user: SessionUser, asker: Asker, sections: string[], id: number): Promise<About> {
	if (!seerrReady()) error(404, 'We couldn’t find that person.');
	const p = await personOf(id).catch(later);
	const titles = p.credits.map((c) => c.title);
	const own = here(titles, sections);
	const by = new Set(p.credits.filter((c) => !c.part).flatMap((c) => [slug(c.title), own.get(slug(c.title))?.key ?? '']));
	const role = (c: Credit) => (c.part && (p.field === 'Acting' || !c.jobs.length) ? c.part : together(c.jobs.slice(0, 2)));
	const best = p.credits.filter((c) => !c.guest).sort((a, b) => weight(b) - weight(a)).map((c) => c.title);
	return {
		name: p.name, bio: p.bio, photo: p.photo,
		line: lineOf(p),
		ready: p.credits.filter((c) => own.has(slug(c.title)))
			.sort((a, b) => Number(a.guest) - Number(b.guest) || b.title.date.localeCompare(a.title.date))
			.slice(0, MOST_HERE).map((c) => ({ ...fromLibrary(own.get(slug(c.title))!), note: role(c) })),
		popular: missing(best, own, asker, sections), by,
		like: () => alike(user, asker, sections, best, new Set(titles.map(slug))).catch(() => [])
	};
}

const ROLES: [string, RegExp][] = [
	['Director', /^(co-)?director$/i], ['Producer', /producer/i], ['Writer', /writer|screenplay|story|novel|teleplay|characters|author|creator/i],
	['Stunts', /stunt|martial arts|fight/i], ['Music', /music|composer|songs/i]
];
/** What the filter on the results page calls it. */
function rolesOf(c: Credit): string[] {
	const roles = c.part ? [/\(voice/i.test(c.part) ? 'Voice' : 'Actor'] : [];
	for (const j of c.jobs) roles.push(ROLES.find(([, is]) => is.test(j))?.[0] ?? 'Other');
	return [...new Set(roles)];
}
/** In the order of the menu. */
export const ROLE_ORDER = ['Actor', 'Voice', ...ROLES.map(([name]) => name), 'Other'];

/** What somebody did for a title they aren't in. */
export const jobOf = (c: Credit) => (c.part ? '' : together(c.jobs.slice(0, 2)));

/** Everything somebody was in or worked on, what is ready first. Talk shows only when they are in the library. */
export async function worksOf(asker: Asker, sections: string[], id: number): Promise<{ line: string; works: { card: Found; title: Title; roles: string[] }[] }> {
	const p = await personOf(id);
	const own = here(p.credits.map((c) => c.title), sections);
	const works = p.credits.toSorted((a, b) => Number(own.has(slug(b.title))) - Number(own.has(slug(a.title))) || Number(a.guest) - Number(b.guest) || weight(b) - weight(a)).flatMap((c) => {
		const item = own.get(slug(c.title));
		// Nobody hears of what is there but not shared with them.
		if (!item && (c.self || isHere(c.title))) return [];
		return [{ card: { ...(item ? fromLibrary(item) : fromTitle(c.title, asker, sections, null)), job: jobOf(c) }, title: c.title, roles: rolesOf(c) }];
	});
	return { line: lineOf(p), works };
}

// ---- Studios, and the networks of shows.

export async function studio(user: SessionUser, asker: Asker, sections: string[], kind: Kind, id: number): Promise<About> {
	if (!seerrReady()) error(404, 'We couldn’t find that studio.');
	const s = await studioOf(kind, id).catch(later);
	// The media server names one studio for each title, and the lists of TMDB only go so far. Together they find the most.
	const own = here(s.titles, sections);
	const items = new Map([...byStudio(s.name, sections), ...own.values()].map((i) => [i.key, i]));
	return {
		name: s.name, bio: '', photo: s.logo,
		line: [kind === 'tv' ? 'Network' : 'Studio', s.place].filter(Boolean).join(' · '),
		ready: [...items.values()].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).slice(0, MOST_HERE).map((i) => fromLibrary(i)),
		popular: missing(s.titles, own, asker, sections), by: new Set(),
		like: () => alike(user, asker, sections, s.titles, new Set(s.titles.map(slug))).catch(() => [])
	};
}
