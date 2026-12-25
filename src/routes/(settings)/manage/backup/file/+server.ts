import { redirect } from '@sveltejs/kit';
import { makeBackup, MIN_PASSWORD } from '#lib/server/backup.ts';
import { downloadName } from '#lib/server/backups.ts';
import { audit } from '#lib/server/db.ts';
import { typedPassword } from '#lib/server/restore-form.ts';
import type { RequestHandler } from './$types';

/** Makes a backup in memory and sends it. The server keeps no copy. */
export const POST: RequestHandler = async ({ request, locals }) => {
	const data = await request.formData();
	const password = typedPassword(data, 'password');
	const back = (problem: string): never => redirect(303, `/manage/backup?problem=${problem}`);
	if (password.length < MIN_PASSWORD) back('short');
	if (password !== data.get('again')) back('differs');
	let file: Buffer;
	try {
		file = await makeBackup(password);
	} catch (error) {
		console.error('A backup could not be made:', error instanceof Error ? error.message : error);
		return back('failed');
	}
	audit(locals.user!.name, 'Downloaded a backup');
	return new Response(new Uint8Array(file), {
		headers: { 'content-type': 'application/octet-stream', 'content-length': String(file.length), 'content-disposition': `attachment; filename="${downloadName()}"`, 'cache-control': 'no-store' }
	});
};
