import { refreshAll } from '$app/navigation';
import { untrack } from 'svelte';

/** Keeps a page current while something on it is moving. Hidden tabs stay quiet. */
export function live(active: () => boolean, seconds: number | (() => number) = 30) {
	$effect(() => {
		if (!active()) return;
		let timer: ReturnType<typeof setTimeout>;
		let current = true;
		let last = Date.now();
		const wait = () => (typeof seconds === 'number' ? seconds : untrack(seconds)) * 1000;
		// The wait starts after an answer, so a slow one isn't thrown away for the next question.
		const look = async () => {
			clearTimeout(timer);
			if (document.visibilityState === 'visible') await refreshAll().catch(() => {});
			last = Date.now();
			clearTimeout(timer);
			if (current) timer = setTimeout(look, wait());
		};
		// Going back and forth between tabs doesn't ask again and again.
		const back = () => void (document.visibilityState === 'visible' && Date.now() - last >= wait() && look());
		timer = setTimeout(look, wait());
		document.addEventListener('visibilitychange', back);
		return () => {
			current = false;
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', back);
		};
	});
}

/** The latest answer of a value that arrives later. It stays on screen while a newer one loads. */
export function arrived<T>(promise: () => Promise<T>, subject: () => string) {
	let kept = $state.raw<{ subject: string; value: T } | null>(null);
	$effect(() => {
		const [asked, about] = [promise(), subject()];
		let current = true;
		void asked.then((value) => current && (kept = { subject: about, value }), () => {});
		return () => (current = false);
	});
	return {
		get value() {
			return kept?.subject === subject() ? kept.value : null;
		}
	};
}
