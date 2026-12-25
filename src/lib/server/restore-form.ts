import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { BackupError, MAX_FILE } from './backup.js';
import { forgetLook, look, restore } from './backups.js';
import { limiter } from './limits.js';
import { createSession } from './sessions.js';

/** A password is taken exactly as it was typed. */
export const typedPassword = (data: FormData, name: string) => {
	const value = data.get(name);
	return typeof value === 'string' && value.length <= 500 ? value : '';
};

/** Only the owner gets here, and nobody has to wait longer than this after mistyping it. */
const mayTry = limiter(10, 10, 5 * 60_000);
const no = (message: string) => fail(400, { restore: true, ok: false, message });

/** The two steps of restoring, for the first setup and for Settings. hooks.server.ts decides who may. */
export const restoreActions = (isNew: () => boolean) => ({
	check: async (event: RequestEvent) => {
		const data = await event.request.formData();
		const file = data.get('file');
		const password = typedPassword(data, 'password');
		if (!(file instanceof File) || !file.size) return no('Pick the backup first.');
		if (file.size > MAX_FILE) return no('That file is too big to be a backup.');
		if (!password) return no('Enter the password of the backup.');
		if (!mayTry(event)) return no('That were many tries. Wait five minutes, and try again.');
		try {
			await look(event.locals.user!, Buffer.from(await file.arrayBuffer()), password);
		} catch (error) {
			if (!(error instanceof BackupError)) throw error;
			return no(error.message);
		}
		return { restore: true, ok: true, message: '' };
	},
	forget: ({ locals }: RequestEvent) => forgetLook(locals.user!),
	restore: async ({ locals, cookies, url }: RequestEvent) => {
		const user = locals.user!;
		try {
			await restore(user, isNew());
		} catch (error) {
			if (!(error instanceof BackupError)) throw error;
			return no(error.message);
		}
		// Whoever has the code of the container keeps that way in.
		if (user.kind === 'local') createSession(cookies, url.protocol === 'https:', user, null);
		redirect(303, '/auth/restored');
	}
});
