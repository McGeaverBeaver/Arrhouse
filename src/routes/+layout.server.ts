import { iconVersion } from '#lib/server/app-icons.ts';
import { inActivity, mayManage, queueOf } from '#lib/rights.ts';
import { attentionCount } from '#lib/server/attention.ts';
import { DEMO, EXAMPLE, LOCAL_LOGIN } from '#lib/server/env.ts';
import { settingUp } from '#lib/server/first.ts';
import { calendarReady } from '#lib/server/services/calendar.ts';
import { connection, mediaServer, serverName } from '#lib/server/services/connections.ts';
import { historyReady } from '#lib/server/services/history.ts';
import { mediaReady } from '#lib/server/services/media.ts';
import { libraryOn } from '#lib/server/services/library.ts';
import { seerrReady } from '#lib/server/services/seerr.ts';
import { menuFor, tilesFor } from '#lib/server/tiles.ts';
import { getSetting } from '#lib/server/db.ts';
import { markAddress } from '#lib/server/server-mark.ts';
import { testOn } from '#lib/server/tester.ts';
import { appearance } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	const admin = locals.user?.role === 'admin';
	const requests = seerrReady();
	// Also for whoever hid all of them, because the page is where they bring them back.
	const apps = locals.user !== null && tilesFor(locals.user).length > 0;
	const on = libraryOn();
	const shelves = (on.movie && mayManage(locals.rights, 'movie')) || (on.tv && mayManage(locals.rights, 'tv'));
	const calendar = locals.user !== null && calendarReady();
	const activity = inActivity(admin, locals.rights);
	const tv = locals.rights.includes('tv') && connection('opendvr') !== null;
	return {
		site: appearance(), iconVersion: iconVersion(), user: locals.user && { name: locals.user.name, email: locals.user.email }, admin, manages: locals.manages, rights: locals.rights, shelves, requests, apps,
		/** Activity, and whether they also have the downloads there. */
		activity, queue: queueOf(admin, locals.rights).length > 0,
		calendar,
		tv,
		analytics: locals.rights.includes('analytics') && (on.movie || on.tv || historyReady()),
		attention: activity || tv ? attentionCount(locals) : 0,
		streams: locals.user !== null && mediaReady(), server: serverName(), mark: locals.user ? markAddress() : '', localLogin: admin && LOCAL_LOGIN, settingUp: admin && settingUp(),
		plexApp: mediaServer() === 'plex' && getSetting('plex_app') !== 'off', test: testOn(), demo: DEMO, example: EXAMPLE,
		menu: locals.user ? menuFor(locals.user) : [],
		// The bar on a phone holds six: Home, Apps and Settings, the Library for who manages it, and then the first of the person's own apps.
		phoneRoom: 4 - Number(shelves) - Number(apps)
	};
};
