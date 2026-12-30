import { read, type Arr } from './arr.js';
import { SERVICES } from './connections.js';
import { isDownloader, SERVICE_OF } from './downloaders.js';
import { ServiceError } from './http.js';
import { seconds } from './recent.js';

/**
 * Downloads that somebody just did something about. Sonarr and Radarr go on listing them until they are done, which
 * can take minutes with a big file. Until then they are left out for everyone. If one is still there after that, it
 * comes back and says so. This is only kept in memory: after a restart they are simply listed again.
 */

export type What = 'import' | 'again' | 'remove';
interface Press {
	what: What;
	since: number;
	/** From when on it counts as done. Until then it is still being sent, or the import runs. */
	done: number;
	/** Sonarr's or Radarr's number for the import, to ask how it goes. */
	command: number;
	ask: number;
	asked: number;
	silent: number;
	looked: number;
	/** Set once it came back: what to say about it. */
	back: string;
}
const presses = new Map<string, Press>();

/** How long after it is done something may still be listed. Both make a new list every minute. */
const GRACE = 90;
/** The first question about an import comes soon, because most are quick. */
const GAPS = [4, 8, 15, 30, 60];
const SILENT_MOST = 5;
/** An import that takes longer than this is shown again, so there is a way out when it hangs. */
const LONGEST = 3 * 3600;

export const clearHandled = () => presses.clear();
export const isHandled = (key: string) => presses.get(key)?.back === '';
export const cameBack = (key: string) => presses.get(key)?.back ?? '';

export function refuseHandled(key: string) {
	if (isHandled(key)) throw new ServiceError(presses.get(key)!.what === 'import' ? 'It’s already being imported.' : 'It’s already being removed.');
}

/** Leaves it out from now on. When the press itself fails, it is back right away, and whoever pressed sees why. */
export async function handle<T>(key: string, what: What, work: (importing: (command: number) => void) => Promise<T>): Promise<T> {
	refuseHandled(key);
	const before = presses.get(key);
	const mine: Press = { what, since: Date.now(), done: Infinity, command: 0, ask: Infinity, asked: 0, silent: 0, looked: Date.now(), back: '' };
	presses.set(key, mine);
	try {
		const result = await work((command) => {
			mine.command = command;
			mine.ask = Date.now() + seconds(GAPS[0]);
		});
		if (!mine.command) mine.done = Date.now();
		return result;
	} catch (error) {
		if (presses.get(key) === mine) {
			if (before) presses.set(key, before);
			else presses.delete(key);
		}
		throw error;
	}
}

interface Command { status?: unknown; message?: unknown; exception?: unknown }

/** The first line of what went wrong, without the name of the program's own error. */
function whyOf(c: Command): string {
	const [message, exception] = [c.message, c.exception].map((v) => (typeof v === 'string' ? v : ''));
	const said = message && !/^failed$/i.test(message) ? message : exception.split('\n')[0].replace(/^[\w.]+(Exception|Error)(\s*\([^)]*\))?:\s*/, '');
	const short = said.trim().slice(0, 200);
	return !short || /[.!?…]$/.test(short) ? short : `${short}.`;
}

async function askAbout(arr: Arr, p: Press) {
	const app = SERVICES[arr].name;
	// Set before the question goes out, so others who look at the same time don't ask as well.
	p.ask = Date.now() + seconds(GAPS[Math.min(++p.asked, GAPS.length - 1)]);
	try {
		const now = await read<Command>(arr, `/command/${p.command}`, {}, 3000);
		if (now.status === 'queued' || now.status === 'started') {
			p.silent = 0;
			if (Date.now() - p.since > seconds(LONGEST)) p.back = `${app} has been importing this for more than three hours. It may be stuck.`;
			return;
		}
		if (now.status === 'completed') return void (p.done = Date.now());
		const why = whyOf(now);
		p.back = `The import didn’t finish. ${why ? `${app} said: ${why}` : `${app} didn’t say why.`}`;
	} catch (error) {
		// It forgets old ones, and then this one has ended.
		if (error instanceof ServiceError && error.status === 404) p.done = Date.now();
		else if (++p.silent >= SILENT_MOST) p.back = `${app} doesn’t say how the import went, so it may not have finished.`;
	}
}

/** Looks at everything that was pressed. `listed` says whether a download is still there, or null when that isn't known. */
export async function settle(listed: (key: string) => boolean | null) {
	await Promise.all([...presses].map(async ([key, p]) => {
		if (p.done === Infinity && !p.command) return;
		const there = listed(key);
		// Nobody looked for a long time, so the same download may have come again since.
		const stale = p.what !== 'import' && Date.now() - p.looked > seconds(600);
		p.looked = Date.now();
		if (there === null) return;
		if (!there || stale) return void presses.delete(key);
		if (p.back) return;
		const arr = key.split('-')[0];
		if (p.done === Infinity && Date.now() >= p.ask) await askAbout(arr as Arr, p);
		if (p.back || Date.now() - p.done < seconds(GRACE)) return;
		const app = SERVICES[isDownloader(arr) ? SERVICE_OF[arr] : (arr as Arr)].name;
		p.back =
			p.what === 'import' ? `The import didn’t finish. ${app} tried it, but the download is still waiting there.`
			: p.what === 'again' ? `${app} still lists this download, so getting another release may not have worked.`
			: `${app} still lists this download, so deleting it may not have worked.`;
	}));
}
