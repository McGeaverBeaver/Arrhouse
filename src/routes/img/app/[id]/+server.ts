import { error } from '@sveltejs/kit';
import { iconType, readIcon } from '#lib/server/icons.ts';
import { tilesFor } from '#lib/server/tiles.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ params, locals }) => {
	const id = Number(params.id);
	// Admins, and whoever manages the App list, also see the icons of hidden apps.
	const bytes = locals.user!.role === 'admin' || locals.manages.includes('apps') || tilesFor(locals.user!).some((t) => t.id === id) ? readIcon(id) : null;
	const type = bytes && iconType(bytes);
	if (!type) error(404, 'Not found');
	return new Response(new Uint8Array(bytes), {
		headers: {
			'content-type': type,
			'cache-control': 'private, max-age=31536000, immutable',
			// An SVG can hold scripts. This stops them if someone opens the file directly.
			'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox"
		}
	});
};
