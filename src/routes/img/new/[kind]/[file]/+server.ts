import { error } from '@sveltejs/kit';
import { outsideImage } from '#lib/server/images.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	if ((params.kind !== 'poster' && params.kind !== 'backdrop' && params.kind !== 'face') || !/^[\w-]+\.(jpg|png)$/.test(params.file)) error(404, 'Not found');
	const image = await outsideImage(params.file, params.kind).catch(() => null);
	if (!image) error(502, 'The picture isn’t available right now.');
	return new Response(new Uint8Array(image), {
		headers: { 'content-type': params.file.endsWith('png') ? 'image/png' : 'image/jpeg', 'cache-control': 'private, max-age=2592000, immutable' }
	});
};
