import { error } from '@sveltejs/kit';
import { cachedImage, facePath, pictureResponse } from '#lib/server/images.ts';
import type { RequestHandler } from './$types';

/** Photos of the cast that Plex or Jellyfin has. */
export const GET: RequestHandler = async ({ params, url }) => {
	const path = facePath(params.at, url.searchParams.get('s') ?? '');
	if (!path) error(404, 'Not found');
	return pictureResponse(await cachedImage(path, 'face').catch(() => null));
};
