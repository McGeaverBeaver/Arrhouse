import { getSetting, setSetting } from './db.js';
import { readMotion } from '#lib/motion.ts';
import { background, logo } from './logo.js';

export const DEFAULT_NAME = 'Arrhouse';
export const DEFAULT_TAGLINE = 'Movies, shows and all your apps in one place.';
export const DEFAULT_LOGO = '/arrhouse.svg';
export const DEFAULT_ACCENT = '#ff8b66';

export function appearance() {
	const accent = getSetting('accent') || DEFAULT_ACCENT;
	return {
		name: getSetting('site_name') || DEFAULT_NAME,
		/** Whether the sign-in page says welcome. */
		welcome: !getSetting('welcome_off'),
		/** The line under the welcome on the sign-in page, for everyone to see. Empty when it is off. */
		tagline: getSetting('tagline_off') ? '' : ownTagline(),
		/** What stands under the ways to sign in. Null for the usual words, which depend on those ways. Empty when it is off. */
		hint: getSetting('hint_off') ? '' : getSetting('hint') || null,
		accent,
		onAccent: textOn(accent),
		logo: logo.address() ?? DEFAULT_LOGO,
		/** For the browser's tab, where words are too small to read. */
		tabIcon: logo.address() ?? '/arrhouse-tab.svg',
		/** Behind the sign-in page. Without one, the drawn pictures are there. */
		background: background.address(),
		motion: { posters: readMotion('posters', getSetting('motion_posters')), drawn: readMotion('drawn', getSetting('motion_drawn')) }
	};
}
/** What the line says when it is on. */
export const ownTagline = () => getSetting('tagline') || DEFAULT_TAGLINE;

/** What this site calls itself to other apps. A header can't hold every letter a name can. */
export const nameForApps = () => appearance().name.replace(/[^\x20-\x7e]/g, '').trim() || DEFAULT_NAME;

export function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Dark or light button text, whichever is easier to read on the colour. */
export function textOn(hex: string): string {
	const l = luminance(hex);
	return (l + 0.05) / (luminance('#2b0f08') + 0.05) >= 1.05 / (l + 0.05) ? '#2b0f08' : '#ffffff';
}

export interface OidcSettings {
	issuer: string;
	clientId: string;
	viewerGroups: string;
	familyGroups: string;
	adminGroups: string;
}

/** No groups at all is something else than never having said which. */
const NONE = ',';
const groups = (name: string, usual: string) => {
	const saved = getSetting(name);
	return saved === NONE ? '' : saved || usual;
};

export const oidcSettings = (): OidcSettings => ({
	issuer: getSetting('oidc_issuer'),
	clientId: getSetting('oidc_client_id'),
	viewerGroups: groups('oidc_viewer_groups', 'arrhouse-users'),
	familyGroups: groups('oidc_family_groups', 'arrhouse-family'),
	adminGroups: groups('oidc_admin_groups', 'arrhouse-admins')
});

export function saveOidcSettings(next: OidcSettings) {
	setSetting('oidc_issuer', next.issuer);
	setSetting('oidc_client_id', next.clientId);
	setSetting('oidc_viewer_groups', next.viewerGroups || NONE);
	setSetting('oidc_family_groups', next.familyGroups || NONE);
	setSetting('oidc_admin_groups', next.adminGroups || NONE);
}
