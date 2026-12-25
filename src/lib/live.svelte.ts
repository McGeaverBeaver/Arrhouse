import { refreshAll } from '$app/navigation';

/** Keeps a page current while something on it is moving. Hidden tabs stay quiet. */
export function live(active: () => boolean, seconds = 30) {
	$effect(() => {
		if (!active()) return;
		let timer: ReturnType<typeof setTimeout>;
		let current = true;
		// The wait starts after an answer, so a slow one isn't thrown away for the next question.
		const look = async () => {
			clearTimeout(timer);
			if (document.visibilityState === 'visible') await refreshAll().catch(() => {});
			clearTimeout(timer);
			if (current) timer = setTimeout(look, seconds * 1000);
		};
		timer = setTimeout(look, seconds * 1000);
		document.addEventListener('visibilitychange', look);
		return () => {
			current = false;
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', look);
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
