import { fail } from '@sveltejs/kit';
import { oidcOn, part, accountIdOf, serverOn } from '#lib/server/server-login.ts';
import { serverName } from '#lib/server/services/connections.ts';
import { isServerOnly } from '#lib/server/roles.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const user = locals.user!;
	return { kind: user.kind, email: user.email, both: serverOn() && oidcOn(), linked: accountIdOf(user.id) !== '', authentik: user.kind !== 'local' && !isServerOnly(user.id) };
};

export const actions: Actions = {
	part: ({ locals }) => {
		if (locals.user!.kind !== 'oidc') return fail(400, { ok: false, message: 'Sign in with your other account first, so you don’t lock yourself out.' });
		part(locals.user!);
		return { ok: true, message: `Your ${serverName()} account is no longer connected.` };
	}
};
