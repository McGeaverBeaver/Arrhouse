import { error } from '@sveltejs/kit';
import { appIcon } from '#lib/server/app-icons.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const icon = await appIcon(params.name);
	if (!icon) error(404, 'Not Found');
	return new Response(new Uint8Array(icon), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
};
