import { redirect } from '@sveltejs/kit';
import { imageType, readLogo } from '#lib/server/logo.ts';
import { DEFAULT_LOGO } from '#lib/server/settings.ts';

export const GET = () => {
	const bytes = readLogo();
	const type = bytes && imageType(bytes);
	if (!type) redirect(302, DEFAULT_LOGO);
	return new Response(new Uint8Array(bytes!), {
		headers: {
			'content-type': type,
			'cache-control': 'public, max-age=31536000, immutable',
			// An SVG can hold scripts. This stops them if someone opens the file directly.
			'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox"
		}
	});
};
