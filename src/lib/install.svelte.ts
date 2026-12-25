import { webAppLink } from './phone.svelte.js';

const LATER = 'install-later';
const TRIED = 'app-tried';
const MONTH = 30 * 86_400_000;

/**
 * How this device can put the site on its Home Screen.
 * `button`: the browser does it when asked. `iphone` and `menu`: someone has to do it by hand, so they get the steps.
 * `safari`: a browser inside another app, such as Messenger, which can't do it at all.
 * `open`: Android says the app is already here. An iPhone never tells a page.
 * `find`: it is here, but this browser didn't open it.
 */
type Way = '' | 'button' | 'iphone' | 'menu' | 'safari' | 'open' | 'find';
export const install = $state({ way: '' as Way, phone: false, android: false, installed: false, asking: false });

/** Storage can be blocked. Then nothing is remembered, and nobody is asked. */
function stored(where: 'localStorage' | 'sessionStorage', key: string, value?: string): string | null | undefined {
	try {
		if (value !== undefined) window[where].setItem(key, value);
		return window[where].getItem(key);
	} catch {
		return undefined;
	}
}

/** Whether it is a good moment to ask by itself: once a month for installing, once per visit for opening the app. */
export function mayAsk(): boolean {
	if (!install.phone || !install.way) return false;
	if (install.way === 'find') return true;
	if (install.way === 'open') return stored('sessionStorage', LATER) === null;
	const said = stored('localStorage', LATER);
	// Chrome on Android offers its own button after a short while. The steps by hand are only for browsers that never do.
	if (install.way === 'menu' && 'onbeforeinstallprompt' in window) return false;
	return said === null || (said !== undefined && said !== 'have' && Date.now() - Number(said) > MONTH);
}

export function lookAtInstall() {
	const { userAgent: ua, maxTouchPoints } = navigator;
	const iphone = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
	const alone = matchMedia('(display-mode: standalone)');
	let here = false;
	install.android = /Android/.test(ua);
	install.phone = iphone || install.android;
	// The page only loads again after a tap on "Open the app" when the browser couldn't open it.
	const tried = !!stored('sessionStorage', TRIED);
	if (tried) sessionStorage.removeItem(TRIED);

	const look = () => {
		install.installed = alone.matches || (navigator as { standalone?: boolean }).standalone === true;
		// Browsers inside other apps leave out the word Safari, or name the app.
		const inside = iphone && (!/Safari\//.test(ua) || /FBAN|FBAV|Instagram|Line\/|GSA\//.test(ua));
		install.way = install.installed ? '' : here ? (tried ? 'find' : 'open') : window.installPrompt ? 'button' : inside ? 'safari' : iphone ? 'iphone' : install.android ? 'menu' : '';
	};
	const done = () => {
		window.installPrompt = undefined;
		install.way = '';
		install.asking = false;
	};
	look();
	if (install.android && !install.installed)
		void navigator.getInstalledRelatedApps?.().then((apps) => {
			here = apps.length > 0;
			look();
		}, () => {});
	addEventListener('installable', look);
	addEventListener('appinstalled', done);
	alone.addEventListener('change', look);
	return () => {
		removeEventListener('installable', look);
		removeEventListener('appinstalled', done);
		alone.removeEventListener('change', look);
	};
}

export async function startInstall() {
	const prompt = window.installPrompt;
	if (!prompt) return;
	const { outcome } = await prompt.prompt();
	// The browser takes each prompt only once.
	window.installPrompt = undefined;
	install.way = outcome === 'accepted' ? '' : install.phone ? 'menu' : '';
	notNow();
}

/** Opens the installed app from its own site. Older versions of Chrome load the page again. */
export const appLink = () => webAppLink(location.origin + location.pathname + location.search);
export const triedApp = () => void stored('sessionStorage', TRIED, '1');

export function notNow(have = false) {
	const opening = install.way === 'open' || install.way === 'find';
	install.asking = false;
	stored(opening ? 'sessionStorage' : 'localStorage', LATER, have ? 'have' : String(Date.now()));
}
