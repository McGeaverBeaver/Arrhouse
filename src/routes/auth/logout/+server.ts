import { redirect } from '@sveltejs/kit';
import { serverOn } from '#lib/server/server-login.ts';
import { signOut } from '#lib/server/sessions.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = ({ cookies, url }) => {
	signOut(cookies, url.protocol === 'https:');
	redirect(303, serverOn() ? '/auth/choose?why=out' : '/auth/signed-out');
};
