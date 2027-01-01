import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

// A build starts the app for a moment, and that must never touch the data of a real one in /config.
if (process.argv.includes('build')) process.env.CONFIG_DIR ||= '.svelte-kit/config';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: { runes: ({ filename }) => (filename.split(/[/\\]/).includes('node_modules') ? undefined : true) },
			adapter: adapter({ precompress: true }),
			// The layout registers it with the version in its address, because Cloudflare keeps .js files.
			serviceWorker: { register: false },
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:'],
					'font-src': ['self'],
					'connect-src': ['self'],
					// Trailers, and the pages that Appearance shows in a frame.
					'frame-src': ['self', 'https://www.youtube-nocookie.com', 'https://www.youtube.com'],
					'object-src': ['none'],
					'base-uri': ['none'],
					'frame-ancestors': ['none']
				}
			}
		})
	],
	// The security policy allows no embedded fonts.
	build: { assetsInlineLimit: 0 },
	test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 15_000 }
});
