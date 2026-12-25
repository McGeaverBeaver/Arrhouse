import { redirect } from '@sveltejs/kit';
import { isRestored } from '#lib/server/first.ts';
import { oidcOn, serverOn } from '#lib/server/server-login.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url, locals }) => {
	if (!isRestored()) redirect(303, '/');
	return { ways: serverOn() || oidcOn(), local: locals.user?.kind === 'local', callback: locals.user?.kind === 'local' && oidcOn() ? `${url.origin}/auth/callback` : '' };
};
