import { error } from '@sveltejs/kit';
import { coverImage, pictureResponse } from '#lib/server/images.ts';
import type { RequestHandler } from './$types';

/** The poster of a show that TMDB has none of. Without one the page shows the title instead. */
export const GET: RequestHandler = async ({ params }) => {
	if (!/^[1-9]\d{0,8}$/.test(params.tmdb)) error(404, 'Not found');
	const { image, keep } = await coverImage(Number(params.tmdb));
	// Remembered by the browser for a while too, so it isn't asked for with every page.
	return image ? pictureResponse(image) : new Response(null, { status: 404, headers: { 'cache-control': keep ? `private, max-age=${keep}` : 'no-store' } });
};
