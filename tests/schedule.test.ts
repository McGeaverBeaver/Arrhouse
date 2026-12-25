import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { daysFrom, fromDay, inWords, isDay, toDay, type Schedule } from '../src/lib/schedule.ts';

const zone = process.env.TZ;
let nextAt: (after: number, s: Schedule) => number;
beforeAll(async () => {
	process.env.TZ = 'America/New_York';
	process.env.CONFIG_DIR = mkdtempSync(join(tmpdir(), 'schedule-'));
	({ nextAt } = await import('../src/lib/server/backups.ts'));
});
afterAll(() => void (zone === undefined ? delete process.env.TZ : (process.env.TZ = zone)));

const plan = (over: Partial<Schedule> = {}): Schedule => ({ every: 'day', step: 1, days: [1], date: 1, time: '04:00', from: '2026-01-01', ...over });
const days = (s: Schedule, from: string, count = 4) => daysFrom(s, toDay(from), count).map(fromDay);
const next = (after: string, s: Schedule) => new Date(nextAt(new Date(after).getTime(), s)).toString().slice(0, 21);

it('counts days, weeks and months from the first day', () => {
	expect(days(plan({ step: 3 }), '2026-01-02')).toEqual(['2026-01-04', '2026-01-07', '2026-01-10', '2026-01-13']);
	expect(days(plan(), '2025-06-01', 1)).toEqual(['2026-01-01']);
	// The first of January 2026 is a Thursday.
	expect(days(plan({ every: 'week', days: [1, 5] }), '2026-01-01')).toEqual(['2026-01-02', '2026-01-05', '2026-01-09', '2026-01-12']);
	expect(days(plan({ every: 'week', step: 2, days: [1, 5] }), '2026-01-01')).toEqual(['2026-01-02', '2026-01-12', '2026-01-16', '2026-01-26']);
	expect(days(plan({ every: 'week', days: [7] }), '2026-01-01', 2)).toEqual(['2026-01-04', '2026-01-11']);
	expect(days(plan({ every: 'month', step: 3, date: 15 }), '2026-01-01')).toEqual(['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15']);
	expect(days(plan({ every: 'month', step: 12, date: 1, from: '2026-01-02' }), '2026-01-02', 2)).toEqual(['2027-01-01', '2028-01-01']);
});

it('uses the last day of a month that is too short', () => {
	expect(days(plan({ every: 'month', date: 31 }), '2026-01-01', 5)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
	expect(days(plan({ every: 'month', date: 30 }), '2028-01-31', 2)).toEqual(['2028-02-29', '2028-03-30']);
});

it('finds the next time, also when the clock changes', () => {
	expect(next('2026-06-01T03:59:00', plan())).toBe('Mon Jun 01 2026 04:00');
	expect(next('2026-06-01T04:00:00', plan())).toBe('Tue Jun 02 2026 04:00');
	expect(next('2026-12-31T23:30:00', plan({ time: '23:15' }))).toBe('Fri Jan 01 2027 23:15');
	// In spring there is no half past two that night, and in autumn there are two of them. It is made once.
	expect(next('2026-03-07T12:00:00', plan({ time: '02:30' }))).toBe('Sun Mar 08 2026 03:30');
	expect(next('2026-03-08T03:30:00', plan({ time: '02:30' }))).toBe('Mon Mar 09 2026 02:30');
	const autumn = plan({ time: '01:30' });
	const first = nextAt(new Date('2026-10-31T12:00:00').getTime(), autumn);
	expect(new Date(nextAt(first, autumn)).getDate()).toBe(2);
});

it('says it in words', () => {
	expect(inWords(plan())).toBe('every day at 4:00 AM');
	expect(inWords(plan({ every: 'week', step: 2, days: [1, 3, 5], time: '18:30' }))).toBe('every 2 weeks on Monday, Wednesday and Friday at 6:30 PM');
	expect(inWords(plan({ every: 'month', date: 22 }))).toBe('every month on the 22nd at 4:00 AM');
	expect(inWords(plan({ every: 'month', date: 31 }))).toBe('every month on the last day at 4:00 AM');
	expect(['2026-02-28', '2028-02-29'].every(isDay) && !['2026-02-29', '2026-13-01', '1999-01-01', 'x'].some(isDay)).toBe(true);
});
