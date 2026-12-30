import { iconVersion } from '#lib/server/app-icons.ts';
import { seerrReady } from '#lib/server/services/seerr.ts';
import { appearance } from '#lib/server/settings.ts';
import { allTiles } from '#lib/server/tiles.ts';

export const GET = ({ url }) => {
	const { name, tagline } = appearance();
	const icon = (file: string, size: number, purpose: 'any' | 'maskable') => ({ src: `/app-icon/${file}?v=${iconVersion()}`, sizes: `${size}x${size}`, type: 'image/png', purpose });
	const shortcut = (title: string, url: string) => ({ name: title, url, icons: [icon('192.png', 192, 'any')] });
	return Response.json(
		{
			id: '/', name, short_name: name, description: tagline || undefined, lang: 'en',
			start_url: '/', scope: '/', display: 'standalone', background_color: '#111113', theme_color: '#111113', categories: ['entertainment'],
			// Lets the site see in Chrome on Android that its own app is installed. The address has to be exactly this one.
			related_applications: [{ platform: 'webapp', url: `${url.origin}/manifest.webmanifest` }],
			// A link to the site goes to the window that is already open.
			launch_handler: { client_mode: ['navigate-existing', 'auto'] },
			icons: [icon('192.png', 192, 'any'), icon('512.png', 512, 'any'), icon('round-192.png', 192, 'maskable'), icon('round-512.png', 512, 'maskable')],
			shortcuts: [shortcut('Search', '/search'), ...(seerrReady() ? [shortcut('Requests', '/requests')] : []), ...(allTiles().some((t) => !t.hidden) ? [shortcut('Apps', '/apps')] : [])]
		},
		{ headers: { 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' } }
	);
};
