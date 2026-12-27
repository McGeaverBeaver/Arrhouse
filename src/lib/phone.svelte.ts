import type { Native } from './types.js';

interface PhoneApp {
	name: string;
	/** What Android opens. The app has to accept this link from a browser, or the website opens instead. */
	android?: { scheme: string; package: string; to: (web: URL) => string; /** Goes along with the link, for the app itself. */ extra?: string };
	iphone?: (web: URL) => string;
}

/** Plex has no address for its web links that its app takes, so the title and server are read from the link. */
function plexTitle(web: URL): string {
	const [, server, query] = web.hash.match(/^#!\/server\/([^/]+)\/details\?(.*)$/) ?? [];
	const key = new URLSearchParams(query).get('key');
	return server && key ? `preplay/?metadataKey=${encodeURIComponent(key)}&server=${server}` : '';
}

/** Taken from each app's own source code, except Plex, which doesn't publish its links. */
export const PHONE_APPS: Record<Native, PhoneApp> = {
	plex: { name: 'Plex', android: { scheme: 'plex', package: 'com.plexapp.android', to: plexTitle }, iphone: (web) => `plex://${plexTitle(web)}` },
	immich: { name: 'Immich', android: { scheme: 'immich', package: 'app.alextran.immich', to: () => '' }, iphone: () => 'immich://' },
	// Its Android app only takes links with a page in them, and 35.1.1 crashes on that page when it wasn't running yet.
	// With an empty file id it leaves the page alone, and just opens. Older versions do the same.
	nextcloud: { name: 'Nextcloud', android: { scheme: 'https', package: 'com.nextcloud.client', to: (web) => `${web.host}/app/openFiles`, extra: 'S.KEY_FILE_ID=' }, iphone: () => 'nextcloud://openFiles' },
	homeassistant: { name: 'Home Assistant', android: { scheme: 'homeassistant', package: 'io.homeassistant.companion.android', to: () => 'navigate/' }, iphone: () => 'homeassistant://navigate/' },
	// Its Android app takes no links from a browser.
	bitwarden: { name: 'Bitwarden', iphone: () => 'bitwarden://' }
};

type Answer = 'app' | 'web';
const SAVED = 'phone-apps';

/** What this phone is, known once the page runs, and what its owner said about each app. Kept on the phone, because it is about the phone. */
export const phone = $state({ os: '' as '' | 'android' | 'iphone', answers: {} as Partial<Record<Native, Answer>>, /** The version of Chrome, or of a browser made from it, on Android. */ chrome: 0, asking: null as { app: Native; url: string } | null });

export function lookAtPhone() {
	const { userAgent, maxTouchPoints } = navigator;
	// An iPad says it is a Mac.
	phone.os = /Android/.test(userAgent) ? 'android' : /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1) ? 'iphone' : '';
	// Samsung's browser doesn't look for web apps that Chrome installed.
	phone.chrome = phone.os === 'android' && !/SamsungBrowser/.test(userAgent) ? Number(userAgent.match(/Chrome\/(\d+)/)?.[1] ?? 0) : 0;
	try {
		phone.answers = JSON.parse(localStorage.getItem(SAVED) ?? '{}');
	} catch {
		// Storage can be blocked. Then nothing is remembered.
	}
}

export function answer(app: Native, said: Answer) {
	phone.answers[app] = said;
	try {
		localStorage.setItem(SAVED, JSON.stringify(phone.answers));
	} catch {
		// As above.
	}
}

export const canOpen = (app: Native) => phone.os !== '' && PHONE_APPS[app][phone.os] !== undefined;
/** Android finds out by itself whether the app is there. An iPhone can't tell a page, so it only counts once someone said so. */
export const opensApp = (app: Native) => canOpen(app) && (phone.answers[app] ?? (phone.os === 'android' ? 'app' : 'web')) === 'app';

export const iphoneLink = (app: Native, url: string) => PHONE_APPS[app].iphone!(new URL(url));

/** The first Chrome that opens someone's installed web app from a link on another page. */
export const OPENS_WEB_APPS = 158;

/**
 * Chrome on Android opens the installed web app that belongs to an address when that address is the way out
 * of a link no app can open. It needs a tap. Without such an app, it goes to the address.
 */
export const webAppLink = (url: string) => `intent://open#Intent;scheme=no-such-app;S.browser_fallback_url=${encodeURIComponent(url)};end`;

/** Everything a link to another site needs. With an app, a phone opens that when it can. */
export function out(app: Native | '', url: string) {
	const link = { href: url, target: '_blank', rel: 'noreferrer', onclick: undefined as ((e: MouseEvent) => void) | undefined };
	if (!app || !canOpen(app)) {
		if (phone.chrome >= OPENS_WEB_APPS) link.href = webAppLink(url);
		return link;
	}
	const { android } = PHONE_APPS[app];
	if (phone.os === 'android') {
		if (android && opensApp(app))
			link.href = `intent://${android.to(new URL(url))}#Intent;scheme=${android.scheme};package=${android.package};${android.extra ? `${android.extra};` : ''}S.browser_fallback_url=${encodeURIComponent(url)};end`;
	} else if (phone.answers[app] !== 'web')
		link.onclick = (e) => {
			e.preventDefault();
			if (phone.answers[app] === 'app') location.href = iphoneLink(app, url);
			else phone.asking = { app, url };
		};
	return link;
}
