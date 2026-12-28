import { quickOn } from '#lib/server/jellyfin-login.ts';
import { signInPosters } from '#lib/server/posters.ts';
import { oidcOn } from '#lib/server/server-login.ts';
import { mediaServer, serverName } from '#lib/server/services/connections.ts';
import type { PageServerLoad } from './$types';

/** What the sign-in pages get for someone who comes for the first time. */
export const load: PageServerLoad = async () => {
	const both = oidcOn();
	return {
		wall: signInPosters(),
		choose: { next: '/', both, why: null, last: null, ask: false, name: serverName(), way: '#', account: '#', other: false },
		jellyfin: !both && mediaServer() === 'jellyfin' ? { joining: false, first: false, out: false, back: false, quick: await quickOn(), account: '' } : null
	};
};
