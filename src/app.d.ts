import type { IncomingMessage } from 'node:http';
import type { Right, SitePart, SessionUser } from '#lib/types.ts';

declare global {
	/** Chrome's own event, which TypeScript doesn't know. Caught in app.html. */
	interface InstallPrompt extends Event {
		prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
	}
	interface Navigator {
		getInstalledRelatedApps?(): Promise<{ platform: string }[]>;
	}
	interface Window {
		installPrompt?: InstallPrompt;
		/** Only until the page has started. */
		typedEarly?: Set<HTMLInputElement | HTMLTextAreaElement>;
	}
	namespace App {
		interface Platform {
			req: IncomingMessage;
		}
		interface Locals {
			user: SessionUser | null;
			/** The parts of the site's settings this person may manage. */
			manages: readonly SitePart[];
			/** Has the last word: the owner, or any admin while there is none. */
			owner: boolean;
			/** What else they may do, such as managing movies. */
			rights: readonly Right[];
		}
	}
}

export {};
