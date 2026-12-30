import type { recent } from './recent.js';

/** What the apps that do the downloading have in common, so the rest doesn't care which one it is. */

export interface Slot {
	/** The app's own number for it. */
	id: string;
	/** What Sonarr and Radarr call it. */
	download: string;
	name: string;
	state: 'downloading' | 'waiting' | 'paused';
	/** In bytes. */
	size: number;
	left: number;
	percent: number;
	/** Until it is done, with everything that comes before it. NaN when that isn't known. */
	minutes: number;
}
/** The slots are in the order they download. `speed` is in bytes per second. */
export interface Queue { paused: boolean; speed: number; slots: Slot[] }

export interface Downloader {
	/** Null when it isn't connected. */
	queue: ReturnType<typeof recent<Queue | null>>;
	pauseAll(paused: boolean): Promise<unknown>;
	pauseOne(id: string, paused: boolean): Promise<unknown>;
	removeOne(id: string): Promise<unknown>;
	/** Puts one in the place of another, which moves down. */
	moveTo(id: string, place: string): Promise<unknown>;
}

/** How many seconds an answer is good for. It is asked for less often when nothing moves. */
export const pace = (q: Queue | null) => (q && !q.paused && q.slots.some((s) => s.state !== 'paused') ? 10 : 30);

/** "1:02:03", and with days in front "1:02:03:04" or "1.02:03:04". */
export function minutes(time = ''): number {
	const m = time.match(/^(?:(\d+)[.:])?(\d+):(\d+):(\d+)(?:\.\d+)?$/);
	return m ? Number(m[1] ?? 0) * 1440 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 60 : NaN;
}
