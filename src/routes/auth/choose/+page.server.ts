import { redirect } from '@sveltejs/kit';
import { lastWay } from '#lib/server/device.ts';
import { DEMO } from '#lib/server/env.ts';
import { signInPosters } from '#lib/server/posters.ts';
import { oidcOn, serverOn } from '#lib/server/server-login.ts';
import { mediaServer, serverName } from '#lib/server/services/connections.ts';
import { safePath } from '#lib/server/roles.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url, locals, cookies }) => {
	const next = safePath(url.searchParams.get('next'));
	const fresh = url.searchParams.has('fresh');
	if (locals.user && !fresh) redirect(303, next);
	if (!serverOn()) redirect(303, '/auth/login');
	const both = oidcOn();
	const server = mediaServer();
	const last = lastWay(cookies);
	const asked = url.searchParams.get('why');
	const why = asked === 'out' || (both && (asked === 'blocked' || asked === 'down')) ? asked : null;
	// With Jellyfin alone there is nothing to choose, and its fields are on a page of ours.
	if (!both && server === 'jellyfin') redirect(303, `/auth/jellyfin?${new URLSearchParams({ next, ...(why ? { why } : {}), ...(fresh ? { fresh: '' } : {}) })}`);
	const rest = `&next=${encodeURIComponent(next)}`;
	return {
		wall: signInPosters(), next, both, why, last: both ? last.way : null,
		/** Whether authentik may be asked if someone is signed in there. Not after signing out: that would sign them in again. */
		ask: !DEMO && both && !why && !fresh && last.then !== 'out',
		name: serverName(), way: `/auth/login?with=${server}${rest}${fresh ? '&fresh' : ''}`,
		account: both ? `/auth/login?with=authentik${rest}` : '',
		// Otherwise the account that was just signed out, or that can't come in, would be used again without asking.
		other: fresh || why === 'blocked' || last.then === 'out'
	};
};
