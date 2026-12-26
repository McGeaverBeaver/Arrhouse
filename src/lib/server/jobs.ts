import { backUpWhenDue } from './backups.js';
import { refreshCalendar } from './services/calendar.js';
import { prepareForYou } from './foryou.js';
import { refreshIcons } from './icons.js';
import { tellPeople } from './push.js';
import { agreeWithSeerr } from './rules.js';
import { prepareLibrary } from './services/library.js';
import { refreshRecordings } from './services/opendvr.js';
import { syncLibrary } from './services/media.js';
import { refreshRequests } from './services/seerr.js';
import { refreshPopular } from './services/history.js';
import { checkUpdateWhenDue } from './update.js';
import { noticeWatched } from './watched.js';

let started = false;

/** The server asks each service once for everyone, however many phones are open. */
export function startJobs() {
	if (started) return;
	started = true;
	const every = (minutes: number, job: () => Promise<void>) => {
		void job();
		setInterval(() => void job(), minutes * 60_000).unref();
	};
	every(5, async () => {
		await syncLibrary();
		await prepareForYou().catch((error) => console.error('Suggestions could not be prepared:', error instanceof Error ? error.message : error));
	});
	every(1, () => backUpWhenDue().catch((error) => console.error('Backups could not be checked:', error instanceof Error ? error.message : error)));
	every(10, refreshCalendar);
	every(10, () => checkUpdateWhenDue().catch((error) => console.error('Updates could not be checked:', error instanceof Error ? error.message : error)));
	every(60, refreshIcons);
	void prepareLibrary();
	every(2, refreshRecordings);
	every(15, refreshPopular);
	every(5, async () => void (await agreeWithSeerr().catch((error) => console.error('Permissions in Seerr could not be checked:', error instanceof Error ? error.message : error))));
	every(1, async () => {
		await refreshRequests();
		void noticeWatched();
		await tellPeople().catch((error) => console.error('Notifications failed:', error instanceof Error ? error.message : error));
	});
}
