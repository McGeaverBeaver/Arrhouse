import { error } from '@sveltejs/kit';
import { cachedImage } from '#lib/server/images.ts';
import { getItem, sectionsFor, SIZES } from '#lib/server/services/media.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	if (!Object.hasOwn(SIZES, params.kind)) error(404, 'Not found');
	const kind = params.kind as keyof typeof SIZES;
	const { sections } = await sectionsFor(locals.user!);
	const item = getItem(params.key, sections);
	const path = kind === 'poster' ? item?.thumb : kind === 'backdrop' ? item?.art : null;
	if (!path) error(404, 'Not found');
	const image = await cachedImage(path, kind).catch(() => null);
	if (!image) error(502, 'The picture isn’t available right now.');
	return new Response(new Uint8Array(image), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=2592000, immutable' } });
};
