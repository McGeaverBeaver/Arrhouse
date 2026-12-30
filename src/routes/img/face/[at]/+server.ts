import { error } from '@sveltejs/kit';
import { unhide } from '#lib/server/crypto.ts';
import { cachedImage, pictureResponse } from '#lib/server/images.ts';
import type { RequestHandler } from './$types';

/** Photos of the cast that Plex or Jellyfin has. */
export const GET: RequestHandler = async ({ params }) => {
	const path = unhide(params.at);
	if (!path) error(404, 'Not found');
	return pictureResponse(await cachedImage(path, 'face').catch(() => null));
};
