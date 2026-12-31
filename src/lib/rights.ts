import { RIGHTS, type Right } from './types.js';

/** The rights that a role can have, in words. */
export const RIGHT_NAMES: { right: Right; name: string; about: string }[] = [
	{ right: 'movies', name: 'Movies', about: 'Adds, changes and deletes them' },
	{ right: 'shows', name: 'TV shows', about: 'Adds, changes and deletes them' },
	{ right: 'downloads', name: 'Downloads', about: 'For the movies or shows above' },
	{ right: 'requests', name: 'Requests', about: 'Approves and declines them' },
	{ right: 'reports', name: 'Reported problems', about: 'Sees them, and who sent them' },
	{ right: 'tv', name: 'TV recordings', about: 'Records and cancels, with OpenDVR' },
	{ right: 'analytics', name: 'Analytics', about: 'Storage, and who watches what' }
];
export const inWords = (rights: readonly Right[]) => RIGHT_NAMES.filter((r) => rights.includes(r.right)).map((r) => r.name).join(', ');

type Kind = 'movie' | 'tv';
const OF: Record<Kind, Right> = { movie: 'movies', tv: 'shows' };
/** Whether someone may manage this kind of title. */
export const mayManage = (rights: readonly Right[], kind: Kind) => rights.includes(OF[kind]);
export const kindsOf = (rights: readonly Right[]) => (['movie', 'tv'] as const).filter((k) => mayManage(rights, k));

/** Whose downloads someone may see and change in Activity. Admins have always had all of them, also without the Library. */
export const queueOf = (admin: boolean, rights: readonly Right[]) =>
	(['movie', 'tv'] as const).filter((k) => admin || (rights.includes('downloads') && mayManage(rights, k))).map((k) => (k === 'movie' ? ('radarr' as const) : ('sonarr' as const)));

/** Whether there is something for them on the first page of Activity. */
export const inActivity = (admin: boolean, rights: readonly Right[]) => admin || queueOf(admin, rights).length > 0 || rights.includes('requests') || rights.includes('reports');

export const areRights = (list: unknown[]): list is Right[] => list.every((r) => (RIGHTS as readonly unknown[]).includes(r));
