import { ServiceError } from './http.js';

export type Answer<T> = { value: T; error: '' } | { value: null; error: string };

/** The tests can't wait for minutes, so they let these clocks run faster. */
const PACE = Number(process.env.TEST_PACE) || 1;
export const seconds = (n: number) => n * 1000 * PACE;

const PATIENCE = [20, 40, 80, 120];

/**
 * Asks a service once for everyone who is looking, and never throws, so a service that is down only
 * costs its own part of a page. An answer is good for `keep` seconds, however many people look.
 * After a failure it waits longer each time, so a service in trouble isn't asked again and again.
 */
export function recent<T>(load: () => Promise<T>, keep: (value: T) => number) {
	let kept: { until: number; answer: Promise<Answer<T>> } | null = null;
	let failed = 0;
	return {
		get(): Promise<Answer<T>> {
			if (kept && Date.now() < kept.until) return kept.answer;
			const mine = { until: Infinity, answer: null as unknown as Promise<Answer<T>> };
			const done = (answer: Answer<T>, wait: number) => {
				mine.until = Date.now() + seconds(wait);
				return answer;
			};
			mine.answer = load().then(
				(value) => ((failed = 0), done({ value, error: '' }, keep(value))),
				(error) => done({ value: null, error: error instanceof ServiceError ? error.message : 'It answered in a way we did not expect.' }, PATIENCE[Math.min(failed++, PATIENCE.length - 1)])
			);
			kept = mine;
			return mine.answer;
		},
		forget: () => void (kept = null)
	};
}
