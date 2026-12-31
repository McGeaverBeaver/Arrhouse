export { gigabytes } from '../size.js';

/** Makes spelling differences not matter: accents, punctuation, and harbour or harbor. */
export function normalise(text: string): string {
	return text
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/['’`]/g, '')
		.replace(/&/g, ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.replace(/(\p{L}{2,})our\b/gu, '$1or')
		.trim();
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function runtime(ms: number | null): string {
	if (!ms) return '';
	const minutes = Math.round(ms / 60_000);
	const h = Math.floor(minutes / 60);
	return [h && `${h} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ');
}

/** 2030-01-31, by the clock of the server. */
export const dayOf = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

/** "about 12 minutes", or nothing when it isn't known. */
export function about(minutes: number): string {
	if (!Number.isFinite(minutes) || minutes <= 0) return '';
	if (minutes < 60) return `about ${plural(Math.max(1, Math.round(minutes)), 'minute')}`;
	const hours = Math.round(minutes / 60);
	return hours < 48 ? `about ${plural(hours, 'hour')}` : `about ${plural(Math.round(hours / 24), 'day')}`;
}

/** "5 minutes ago" is easier to judge than a date, until it is long ago. */
export function ago(at: number): string {
	const minutes = Math.floor((Date.now() - at) / 60_000);
	if (minutes < 2) return 'just now';
	if (minutes < 60) return `${minutes} minutes ago`;
	if (minutes < 1440) return `${plural(Math.floor(minutes / 60), 'hour')} ago`;
	return minutes < 1440 * 30 ? `${plural(Math.floor(minutes / 1440), 'day')} ago` : new Date(at).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' });
}
