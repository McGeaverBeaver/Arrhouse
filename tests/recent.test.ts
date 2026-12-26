import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { recent } from '../src/lib/server/services/recent.ts';

beforeAll(() => void vi.useFakeTimers());
afterAll(() => void vi.useRealTimers());

/** Looks every five seconds with several people, and counts what the service gets. */
async function watch(minutes: number, ask: () => Promise<unknown>) {
	for (let i = 0; i < minutes * 12; i++) {
		await Promise.all([ask(), ask(), ask()]);
		await vi.advanceTimersByTimeAsync(5000);
	}
}

it('asks once for everyone, and not more often than the answer is good for', async () => {
	let asked = 0;
	const queue = recent(async () => ++asked, () => 30);
	await watch(10, () => queue.get());
	expect(asked).toBe(20);
	queue.forget();
	expect(await queue.get()).toEqual({ value: 21, error: '' });
});

it('waits longer after each failure, and is back to normal once it answers', async () => {
	let [asked, down] = [0, true];
	const queue = recent(async () => {
		asked++;
		if (down) throw new Error('no');
		return 'here';
	}, () => 30);
	await watch(20, () => queue.get());
	expect(asked).toBeLessThanOrEqual(13);
	expect((await queue.get()).error).not.toBe('');
	down = false;
	await vi.advanceTimersByTimeAsync(120_000);
	expect(await queue.get()).toEqual({ value: 'here', error: '' });
	down = true;
	await vi.advanceTimersByTimeAsync(30_000);
	asked = 0;
	await watch(1, () => queue.get());
	expect(asked).toBe(2);
});
