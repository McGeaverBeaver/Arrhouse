import { audit, db, getSetting, setSetting } from './db.js';
import { LOCAL_LOGIN } from './env.js';

/**
 * The first setup. It is open on a new site until a real admin has signed in, and never again after that.
 * While it is open the one-time code in the container's log is the only way in, so whoever happens to
 * find a new site first can't take it.
 */
export function settleSetup() {
	if (getSetting('setup')) return;
	// A site from before there was a setup has people already.
	setSetting('setup', db.prepare('SELECT 1 FROM users').get() ? 'done' : 'open');
}
/** It is open again after a backup was restored, until an admin has signed in: the ways to sign in may not work here. */
export const reopen = () => setSetting('setup', 'restored');
export const isRestored = () => getSetting('setup') === 'restored';
export const settingUp = () => getSetting('setup') === 'open' || isRestored();
export const localOn = () => LOCAL_LOGIN || settingUp();

/** Who finished it, and until when they may see what to do next. Only kept in memory, so a restart ends it too. */
let ready: { user: string; until: number } | null = null;

export function finishSetup(user: { id: string; name: string }) {
	const restored = isRestored();
	setSetting('setup', 'done');
	ready = { user: user.id, until: Date.now() + 10 * 60_000 };
	audit(user.name, restored ? 'Signed in after the backup was restored' : 'Finished setting up the site');
}
/** The page with what to do next is for the person who finished the setup, and shows once. */
export function takeReady(user: string): boolean {
	const good = ready !== null && ready.user === user && Date.now() < ready.until;
	if (good) ready = null;
	return good;
}
