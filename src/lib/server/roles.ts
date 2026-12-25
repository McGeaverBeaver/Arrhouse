import { ROLES, type Role } from '#lib/types.ts';
import type { OidcSettings } from './settings.js';

export const split = (list: string) => list.split(',').map((g) => g.trim()).filter(Boolean);

/** The highest role that any of the person's groups gives them, or null for no access. */
export function roleFor(groups: string[], map: Pick<OidcSettings, 'viewerGroups' | 'familyGroups' | 'adminGroups'>): Role | null {
	const has = (list: string) => split(list).some((g) => groups.includes(g));
	if (has(map.adminGroups)) return 'admin';
	if (has(map.familyGroups)) return 'family';
	if (has(map.viewerGroups)) return 'viewer';
	return null;
}

/** People who only ever signed in with an account on the media server. Their email address is what Plex says it is, and Jellyfin has none, so nothing goes by it. */
export const isServerOnly = (userId: string) => /^(plex|jellyfin):/.test(userId);

export const atLeast = (role: Role, needed: Role) => ROLES.indexOf(role) >= ROLES.indexOf(needed);

/** Only paths inside this site, so a crafted link can't send people elsewhere after sign-in. */
export function safePath(path: string | null | undefined): string {
	if (!path || !path.startsWith('/') || /[\\\u0000-\u001f]/.test(path)) return '/';
	const url = new URL(path, 'http://internal.invalid');
	if (url.origin !== 'http://internal.invalid' || url.pathname.startsWith('//') || url.pathname.startsWith('/auth/')) return '/';
	return url.pathname + url.search;
}
