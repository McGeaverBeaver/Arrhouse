import type { Status } from './types.ts';

/** Where a title stands, short enough for one line, such as a suggestion. The preview has the whole sentence. */
export const SHORT: Partial<Record<Status['state'], string>> = {
	ready: 'Ready to watch', partial: 'Some seasons ready', waiting: 'Waiting for approval', approved: 'Approved', downloading: 'Downloading',
	stuck: 'Needs attention', declined: 'Declined', blocked: 'Not available'
};
export const shortOf = (s: Status) => SHORT[s.state] ?? (s.state === 'elsewhere' ? s.text : '');
