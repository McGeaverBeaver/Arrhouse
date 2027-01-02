import { saveStorage } from './analytics.js';
import { backUpWhenDue } from './backups.js';
import { tellFollowers } from './bells.js';
import { tellAboutDisks, tellAboutDownloads, tellAboutRecordings, tellTheWeek } from './troubles.js';
import { markAddress } from './server-mark.js';
import { refreshCalendar } from './services/calendar.js';
import { prepareForYou } from './foryou.js';
import { followSeries } from './follow.js';
import { refreshIcons } from './icons.js';
import { refreshKnown } from './known.js';
import { keepPosters } from './posters.js';
import { tellAboutRequests } from './request-news.js';
import { agreeWithSeerr } from './rules.js';
import { lookForAccounts } from './seerr-accounts.js';
import { prepareLibrary } from './services/library.js';
import { refreshRecordings } from './services/opendvr.js';
import { clearLeftBehind } from './services/gone.js';
import { syncLibrary } from './services/media.js';
import { afterReading, refreshRequests } from './services/seerr.js';
import { refreshSeasons } from './services/seasons.js';
import { refreshPopular } from './services/history.js';
import { settleTv } from './tv-requests.js';
import { checkUpdateWhenDue } from './update.js';

const failing = (error: unknown) => console.error('Notifications failed:', error instanceof Error ? error.message : error);
const tellNews = () => void tellAboutRequests().catch(failing);
let started = false;

/** When someone last opened or refreshed something. While nobody is here, some things are asked less often. */
let here = Date.now();
const QUIET = 5 * 60_000;
let catchUp: (() => void)[] = [];
export function someoneIsHere() {
	const was = here;
	here = Date.now();
	if (here - was > QUIET) for (const job of catchUp) job();
}

/** The server asks each service once for everyone, however many phones are open. */
export function startJobs() {
	if (started) return;
	started = true;
	/** `quiet` is how many minutes there are between two times while nobody is here. */
	const every = (minutes: number, job: () => Promise<unknown>, quiet = minutes) => {
		let last = 0;
		const run = () => {
			last = Date.now();
			void job();
		};
		run();
		// A little less than the whole time, because a timer is never exact.
		const due = (wait: number) => Date.now() - last > wait * 60_000 - 5000;
		setInterval(() => (Date.now() - here < QUIET || due(quiet)) && run(), minutes * 60_000).unref();
		if (quiet > minutes) catchUp.push(() => due(minutes) && run());
	};
	every(5, async () => {
		await syncLibrary();
		for (const job of [tellAboutRequests, tellFollowers, () => tellTheWeek()]) await job().catch(failing);
		await prepareForYou().catch((error) => console.error('Suggestions could not be prepared:', error instanceof Error ? error.message : error));
	}, 15);
	every(1, () => backUpWhenDue().catch((error) => console.error('Backups could not be checked:', error instanceof Error ? error.message : error)));
	every(10, async () => {
		await refreshRequests();
		await clearLeftBehind();
	});
	every(10, refreshCalendar);
	every(10, () => checkUpdateWhenDue().catch((error) => console.error('Updates could not be checked:', error instanceof Error ? error.message : error)));
	every(10, () => refreshSeasons().catch((error) => console.error('The seasons could not be counted:', error instanceof Error ? error.message : error)));
	every(60, () => saveStorage().catch((error) => console.error('The free space could not be saved:', error instanceof Error ? error.message : error)).then(tellAboutDisks).catch(failing));
	every(15, () => tellAboutDownloads().catch(failing));
	every(60, () => lookForAccounts().catch((error) => console.error('Accounts in Seerr could not be read:', error instanceof Error ? error.message : error)));
	every(60, () => followSeries().catch((error) => console.error('Followed series could not be checked:', error instanceof Error ? error.message : error)));
	every(60, refreshIcons);
	every(60, async () => void markAddress());
	every(30, refreshKnown);
	void prepareLibrary().then(() => every(60, () => keepPosters().catch((error) => console.error('The posters could not be kept:', error instanceof Error ? error.message : error))));
	every(2, async () => {
		await refreshRecordings();
		settleTv();
		await tellAboutRecordings().catch(failing);
	}, 10);
	every(15, refreshPopular);
	every(5, async () => void (await agreeWithSeerr().catch((error) => console.error('Permissions in Seerr could not be checked:', error instanceof Error ? error.message : error))));
	afterReading(tellNews);
	every(1, refreshRequests, 5);
}
