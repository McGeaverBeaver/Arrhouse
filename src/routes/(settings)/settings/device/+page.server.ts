import { publicKey } from '#lib/server/push.ts';
import { askerFor } from '#lib/server/requests.ts';
import { tilesFor } from '#lib/server/tiles.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const user = locals.user!;
	return {
		natives: tilesFor(user).map((t) => t.native),
		pushKey: (user.kind !== 'local' && (locals.rights.includes('requests') || locals.rights.includes('reports'))) || (await askerFor(user)).account ? publicKey() : ''
	};
};
