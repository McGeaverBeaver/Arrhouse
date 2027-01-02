import type { SitePart } from './types.js';

/** The pages of Settings, in the order of the list. */
export interface Entry { href: string; name: string; about: string; icon: string; /** The picture on top of the page, in static/settings. */ art?: string; /** One line under the title. */ lead?: string }

const YOU: Record<'menu' | 'requests' | 'home' | 'genres' | 'device' | 'test' | 'account', Entry> = {
	menu: { href: '/settings/menu', art: 'menu', name: 'My apps', about: 'Which ones you see, and their order', icon: 'M4 6h16M4 12h16M4 18h10' },
	requests: { href: '/requests', art: 'requests', name: 'Requests', about: 'Everything that was asked for, by you and others', icon: 'M5 4h14v16l-7-4-7 4z' },
	home: { href: '/settings/home', art: 'home', lead: 'Only your own Home.', name: 'Home page', about: 'What comes first on your Home', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
	genres: { href: '/settings/genres', lead: 'What every genre shows first. Only for you.', name: 'Genre defaults', about: 'What a genre shows first', icon: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M8 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5' },
	device: { href: '/settings/device', art: 'device', lead: 'Only for this device.', name: 'This device', about: 'Installing the app, and opening others', icon: 'M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2' },
	test: { href: '/settings/test', name: 'Streaming test', about: 'How well movies should play on this device', icon: 'M3 5h18v12H3zM8 21h8M10 8.500l4.500 2.500-4.500 2.500z' },
	account: { href: '/settings/account', art: 'account', name: 'My account', about: 'The ways you sign in', icon: 'M12 11.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1.500a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5V21' }
};
const SITE: (Entry & { part: SitePart })[] = [
	{ part: 'people', href: '/manage/people', art: 'people', name: 'People', about: 'Who has access, and their limits', icon: 'M15.500 20v-1.500a4 4 0 0 0-4-4h-4a4 4 0 0 0-4 4V20M9.500 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7M20.500 20v-1.500a4 4 0 0 0-3-3.900M15.500 4.200a3.500 3.500 0 0 1 0 6.600' },
	{ part: 'apps', href: '/manage/apps', art: 'apps', name: 'App list', about: 'Add apps, and who sees them', icon: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM17 14v6M14 17h6' },
	{ part: 'connections', href: '/manage', art: 'connections', name: 'Connections', about: 'Plex, Seerr, Sonarr, Radarr and more', icon: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4' },
	{ part: 'sign-in', href: '/manage/sign-in', art: 'sign-in', name: 'Sign-in', about: 'authentik, Plex, and who gets which role', icon: 'M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3' },
	{ part: 'appearance', href: '/manage/appearance', art: 'appearance', name: 'Appearance', about: 'Name, logo, colour and the sign-in page', icon: 'M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9.500v.1' },
	{ part: 'appearance', href: '/manage/home', art: 'home', lead: 'What everyone starts with.', name: 'Default home page', about: 'What comes first on Home for everyone', icon: 'M4 11l8-7 8 7v9H4zM9 13h6M9 16.500h6' }
];

const CHANGES: Entry & { part: SitePart } = { part: 'people', href: '/manage/changes', art: 'changes', lead: 'Who changed what.', name: 'Recent changes', about: 'Who changed what, and when', icon: 'M12 7v5l3.500 2M4.500 9a8 8 0 1 1-.5 3M4 5v4h4' };

const TEST: Entry & { part: SitePart } = { part: 'connections', href: '/manage/test', art: 'check', name: 'Test setup', about: 'What the streaming test checks, and how it went', icon: YOU.test.icon };

/** For the owner alone. */
const BACKUP: Entry = { href: '/manage/backup', art: 'backup', lead: 'Everything on this site. Movies and shows aren’t in it.', name: 'Backup', about: 'Save everything, or bring it back', icon: 'M4 7v10c0 1.700 3.600 3 8 3s8-1.300 8-3V7M4 7c0 1.700 3.600 3 8 3s8-1.300 8-3-3.600-3-8-3-8 1.300-8 3M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3' };

/** At the end of the list, and only for people who manage a part of the site. */
export const VERSION: Entry = { href: '/manage/version', art: 'version', name: 'Version', about: '', icon: '' };

/** What each part is called, in the same order. */
export const PART_NAMES = SITE.filter((e) => e.href !== '/manage/home').map(({ part, name, about }) => ({ part, name, about }));

/** The texts are written for Plex, and go for any media server. */
const named = (e: Entry, server: string): Entry => ({ ...e, about: e.about.replace('Plex', server) });

/** Someone without apps has no menu to choose, one way to sign in leaves nothing to connect, there are no requests without Seerr, and people see only the parts of the site they may manage. */
export const groups = (manages: readonly SitePart[], apps: boolean, account: boolean, requests: boolean, owner: boolean, server: string, test: boolean, personal: boolean) => [
	{ name: 'You', links: [...(apps ? [YOU.menu] : []), YOU.home, ...(requests && personal ? [YOU.genres] : []), ...(requests ? [YOU.requests] : []), YOU.device, ...(test ? [YOU.test] : []), ...(account ? [YOU.account] : [])] },
	...(manages.length ? [{ name: 'Site', links: [...[...SITE.slice(0, 3), TEST, ...SITE.slice(3), CHANGES].filter((e) => manages.includes(e.part)), ...(owner ? [BACKUP] : [])].map((e) => named(e, server)) }] : [])
];
/** Pages that belong to one in the list. */
const UNDER: Record<string, string> = { '/manage/apps/arrange': '/manage/apps', '/manage/people/roles': '/manage/people' };
export const entryAt = (path: string) => [...Object.values(YOU), ...SITE, TEST, CHANGES, BACKUP, VERSION].find((e) => e.href === (UNDER[path] ?? path));
