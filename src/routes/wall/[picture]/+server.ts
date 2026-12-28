import { error } from '@sveltejs/kit';
import { drawnPoster, postersOn } from '#lib/server/posters.ts';
import { sendPicture } from '#lib/server/send.ts';
import type { RequestHandler } from './$types';

/** A poster behind the sign-in page, for everyone. While it is off, only for who is looking at the preview. */
export const GET: RequestHandler = async ({ params, locals }) => {
	const bytes = postersOn() || locals.manages.includes('appearance') ? await drawnPoster(params.picture) : null;
	if (!bytes) error(404, 'There is no such picture.');
	return sendPicture(bytes, 'image/webp', { 'cache-control': 'private, max-age=3600' });
};
