import { ServiceError } from './http.js';

export type Answer<T> = { value: T; error: '' } | { value: null; error: string };

/**
 * Asks a service once for everyone who is looking, and never throws, so a service that is down only
 * costs its own part of a page. A failure is remembered longer, so the page doesn't wait for it again and again.
 */
export function recent<T>(load: () => Promise<T>) {
	let kept: { until: number; answer: Promise<Answer<T>> } | null = null;
	return {
		get(): Promise<Answer<T>> {
			if (kept && Date.now() < kept.until) return kept.answer;
			const mine = { until: Infinity, answer: null as unknown as Promise<Answer<T>> };
			const done = (answer: Answer<T>, seconds: number) => {
				mine.until = Date.now() + seconds * 1000;
				return answer;
			};
			mine.answer = load().then(
				(value) => done({ value, error: '' }, 3),
				(error) => done({ value: null, error: error instanceof ServiceError ? error.message : 'It answered in a way we did not expect.' }, 20)
			);
			kept = mine;
			return mine.answer;
		},
		forget: () => void (kept = null)
	};
}
