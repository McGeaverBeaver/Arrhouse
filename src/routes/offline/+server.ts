import { appIcon } from '#lib/server/app-icons.ts';
import { appearance } from '#lib/server/settings.ts';

const safe = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Each phone keeps a copy of this page for when the site can't be reached, so everything it needs is inside it. */
export const GET = async () => {
	const name = safe(appearance().name);
	const icon = (await appIcon('192.png'))!.toString('base64');
	return new Response(
		`<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
		<meta name="theme-color" content="#111113" />
		<meta http-equiv="refresh" content="20" />
		<title>${name}</title>
		<style>
			body { box-sizing: border-box; min-height: 100vh; min-height: 100dvh; margin: 0; padding: 40px 28px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #111113; color: #f6f6f4; font: 17px/1.5 system-ui, sans-serif; text-align: center; }
			h1 { margin: 20px 0 8px; font-size: 27px; line-height: 1.15; letter-spacing: -0.02em; font-weight: 600; }
			p { margin: 0; max-width: 32ch; color: #a8a8a8; }
			a { margin-top: 28px; padding: 13px 26px; border-radius: 8px; background: #f6f6f4; color: #111113; font-weight: 600; text-decoration: none; }
		</style>
	</head>
	<body>
		<img src="data:image/png;base64,${icon}" alt="" width="112" height="112" />
		<h1>Can’t reach ${name}</h1>
		<p>Check your internet connection. If that’s fine, ${name} will be back in a moment.</p>
		<a href="">Try again</a>
	</body>
</html>`,
		{ headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } }
	);
};
