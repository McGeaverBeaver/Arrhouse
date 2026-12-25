/**
 * When something is done by itself: every so many days, weeks or months, at one time of the day. It only knows calendar
 * days, counted from 1970, so the server and a browser in another time zone come to the same answer.
 */
export type Unit = 'day' | 'week' | 'month';
export interface Schedule {
	every: Unit;
	/** Every so many days, weeks or months. */
	step: number;
	/** For weeks: 1 is Monday, 7 is Sunday. */
	days: number[];
	/** For months. A shorter month uses its last day, so 31 is always the last day. */
	date: number;
	/** "04:00" */
	time: string;
	/** "2026-12-25". Nothing happens before it, and "every 2 weeks" is counted from it. */
	from: string;
}
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const MOST = { day: 90, week: 12, month: 12 } as const;

const DAY = 86_400_000;
export const toDay = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;
/** Whether it is a day that exists, in this century. */
export const isDay = (iso: string) => /^20\d\d-\d\d-\d\d$/.test(iso) && Number.isFinite(toDay(iso)) && fromDay(toDay(iso)) === iso;
export const fromDay = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
/** 1970 began on a Thursday. */
export const weekday = (day: number) => ((day + 3) % 7) + 1;
const week = (day: number) => Math.floor((day + 3) / 7);

function fits(s: Schedule, day: number): boolean {
	const from = toDay(s.from);
	if (s.every === 'day') return (day - from) % s.step === 0;
	if (s.every === 'week') return s.days.includes(weekday(day)) && (week(day) - week(from)) % s.step === 0;
	const [at, start] = [new Date(day * DAY), new Date(from * DAY)];
	const length = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate();
	const months = (at.getUTCFullYear() - start.getUTCFullYear()) * 12 + at.getUTCMonth() - start.getUTCMonth();
	return at.getUTCDate() === Math.min(s.date, length) && months % s.step === 0;
}

/** The first few days it falls on, from this day on. */
export function daysFrom(s: Schedule, day: number, count: number): number[] {
	const found: number[] = [];
	const first = Math.max(day, toDay(s.from));
	for (let d = first; d < first + 366 * (count + 1) && found.length < count; d++) if (fits(s, d)) found.push(d);
	return found;
}

const list = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
export const nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
export const clock = (time: string) => new Date(`1970-01-01T${time}:00Z`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });

/** "every 2 weeks on Monday and Friday at 4:00 AM" */
export function inWords(s: Schedule): string {
	const every = s.step === 1 ? `every ${s.every}` : `every ${s.step} ${s.every}s`;
	const on = s.every === 'week' ? ` on ${list(s.days.map((d) => WEEKDAYS[d - 1]))}` : s.every === 'month' ? ` on ${s.date === 31 ? 'the last day' : `the ${nth(s.date)}`}` : '';
	return `${every}${on} at ${clock(s.time)}`;
}
