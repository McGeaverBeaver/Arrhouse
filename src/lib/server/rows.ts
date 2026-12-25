import type { SessionUser } from '#lib/types.ts';
import { getSetting } from './db.js';
import { recorded } from './services/opendvr.js';
import { tilesFor } from './tiles.js';

/** What OpenDVR recorded follows its app in the App list: the same people see it, it opens the same address, and hiding the app hides the row. */
export function tvFor(user: SessionUser) {
	const tile = Number(getSetting('app:opendvr'));
	const app = tile && tilesFor(user).find((t) => t.id === tile && !t.away)?.url;
	return app ? recorded(app, 16) : [];
}
