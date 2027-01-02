import { ownerStatus } from '#lib/server/owner.ts';
import { serverOn } from '#lib/server/server-login.ts';
import { tilesFor } from '#lib/server/tiles.ts';
import { update, VERSION } from '#lib/server/update.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => ({
	hasApps: tilesFor(locals.user!).length > 0,
	hasAccount: serverOn() && locals.user!.kind !== 'local',
	personal: locals.user!.kind !== 'local',
	owner: locals.owner,
	// Why every admin can change everything is only for the people who can.
	version: locals.manages.length ? { is: VERSION, next: update() } : null,
	ownerIs: locals.owner ? ownerStatus() : null
});
