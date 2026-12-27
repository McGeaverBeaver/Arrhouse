import { version } from '../../../package.json';
import { getSetting, setSetting } from './db.js';
import { DEMO } from './env.js';
import { getJson, ServiceError } from './services/http.js';

/**
 * Whether there is a newer version. GitHub is asked about once a day and told nothing about this site. A release appears
 * there after its image is ready, so what is found here can be installed right away.
 */
export const VERSION = version;
const REPOSITORY = 'McGeaverBeaver/Arrhouse';
export const releasePage = (v: string) => `https://github.com/${REPOSITORY}/releases/tag/v${v}`;
const DAY = 864e5;
const HOUR = 36e5;

const numbers = (v: string) => v.split('.').map(Number);
export function newer(a: string, b: string): boolean {
	const [x, y] = [numbers(a), numbers(b)];
	const i = x.findIndex((n, i) => n !== y[i]);
	return i >= 0 && x[i] > y[i];
}

export const checksUpdates = () => getSetting('update_off') !== '1';
export const turnUpdates = (on: boolean) => setSetting('update_off', on ? '' : '1');
/** The newest version, when that isn't this one. */
export function update(): string {
	const seen = getSetting('update_seen');
	return checksUpdates() && seen && newer(seen, VERSION) ? seen : '';
}
export const lastCheck = () => Number(getSetting('update_at'));

let tried = 0;
/** Says in a sentence what went wrong, or nothing. */
export async function checkUpdate(): Promise<string> {
	tried = Date.now();
	if (DEMO) {
		// Looks the same there, and asks nobody.
		setSetting('update_at', String(tried));
		return '';
	}
	try {
		const url = new URL(`/repos/${REPOSITORY}/releases/latest`, process.env.GITHUB_API_URL || 'https://api.github.com');
		const found = await getJson<{ tag_name?: unknown; draft?: boolean; prerelease?: boolean }>(url, { 'user-agent': 'Arrhouse' });
		const tag = typeof found.tag_name === 'string' ? found.tag_name.match(/^v?(\d{1,5}\.\d{1,5}\.\d{1,5})$/)?.[1] : undefined;
		// Something like 1.1.0-beta is not for everyone.
		if (tag && !found.draft && !found.prerelease) setSetting('update_seen', tag);
		setSetting('update_at', String(Date.now()));
		return '';
	} catch (error) {
		// It can also start an answer and never finish it, or say something else than expected.
		if (!(error instanceof ServiceError)) console.error('GitHub gave no usable answer:', error instanceof Error ? error.message : error);
		return 'GitHub couldn’t be reached. It tries again by itself.';
	}
}
/** A wrong clock can put the last look in the future. */
const past = (at: number, long: number) => Math.abs(Date.now() - at) >= long;
export async function checkUpdateWhenDue() {
	if (checksUpdates() && past(lastCheck(), DAY) && past(tried, HOUR)) await checkUpdate();
}
