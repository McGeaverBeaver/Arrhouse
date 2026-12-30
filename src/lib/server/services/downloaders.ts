import { nzbget } from './nzbget.js';
import { sabnzbd } from './sabnzbd.js';
import type { Downloader } from './slots.js';

/** By the short name that is in the id of each download. */
export const DOWNLOADERS = { sab: sabnzbd, nzb: nzbget } satisfies Record<string, Downloader>;
export type DownloaderId = keyof typeof DOWNLOADERS;
export const DOWNLOADER_IDS = Object.keys(DOWNLOADERS) as DownloaderId[];
/** What each is called among the connections. */
export const SERVICE_OF = { sab: 'sabnzbd', nzb: 'nzbget' } as const satisfies Record<DownloaderId, string>;
export const isDownloader = (id: string): id is DownloaderId => Object.hasOwn(DOWNLOADERS, id);
