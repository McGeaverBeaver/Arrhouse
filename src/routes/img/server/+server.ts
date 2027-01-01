import { error } from '@sveltejs/kit';
import { iconType } from '#lib/server/icons.ts';
import { markBytes } from '#lib/server/server-mark.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	const bytes = markBytes();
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
