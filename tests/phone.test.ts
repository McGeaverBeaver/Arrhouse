import { beforeEach, expect, it, vi } from 'vitest';
import { iphoneLink, lookAtPhone, out } from '../src/lib/phone.svelte.js';

const CLOUD = 'https://cloud.example.com/';
const PIXEL = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const on = (userAgent: string, answers = '{}') => {
	vi.stubGlobal('navigator', { userAgent, maxTouchPoints: 5 });
	vi.stubGlobal('localStorage', { getItem: () => answers, setItem() {} });
	lookAtPhone();
};
beforeEach(() => vi.unstubAllGlobals());

it('opens Nextcloud on Android without its page, because the app crashes on that when it starts', () => {
	on(PIXEL);
	expect(out('nextcloud', CLOUD).href).toBe(
		'intent://cloud.example.com/app/openFiles#Intent;scheme=https;package=com.nextcloud.client;S.KEY_FILE_ID=;S.browser_fallback_url=https%3A%2F%2Fcloud.example.com%2F;end'
	);
	expect(out('plex', 'https://app.plex.tv/').href).toBe('intent://#Intent;scheme=plex;package=com.plexapp.android;S.browser_fallback_url=https%3A%2F%2Fapp.plex.tv%2F;end');
});

it('opens the website when the owner of the phone chose that', () => {
	on(PIXEL, '{"nextcloud":"web"}');
	expect(out('nextcloud', CLOUD).href).toBe(CLOUD);
});

it('sends an iPhone to the files of Nextcloud', () => expect(iphoneLink('nextcloud', CLOUD)).toBe('nextcloud://openFiles'));
