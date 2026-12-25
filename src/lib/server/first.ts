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

export function finishSetup(name: string) {
	const restored = isRestored();
	setSetting('setup', 'done');
	setSetting('setup_at', String(Date.now()));
	audit(name, restored ? 'Signed in after the backup was restored' : 'Finished setting up the site');
}
/** The page with what to do next, for a while after the setup. */
export const justSetUp = () => Date.now() - Number(getSetting('setup_at')) < 24 * 3_600_000;
