import type { Status } from './types.ts';

/** Where a title stands, short enough for one line. The preview has the whole sentence. */
export const SHORT: Partial<Record<Status['state'], string>> = {
	ready: 'Ready to watch', partial: 'Some seasons ready', waiting: 'Waiting for approval', approved: 'On its way', downloading: 'Downloading',
	stuck: 'Needs attention', declined: 'Declined', blocked: 'Not available', elsewhere: 'Not shared with you'
};
