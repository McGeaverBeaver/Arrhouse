/** How long a finger rests on a row before it can be moved, and how far it may slip meanwhile. */
const [HOLD, SLIP] = [350, 10];

/**
 * Takes rows of a list by their handle. A mouse moves one right away. A finger has to hold it first, so a swipe over the
 * list only scrolls the page. `follow` says where the pointer is, and `done` comes once it let go.
 */
export function holding<K>(follow: (key: K, y: number) => void, done: () => void = () => {}) {
	let held = $state<K | null>(null);
	let pointer = -1;
	let [startX, startY, y] = [0, 0, 0];
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Ends listening on the window. Not on the row, because one that moves in the page loses hold of the pointer. */
	let listening: AbortController | null = null;

	function stop() {
		clearTimeout(timer);
		listening?.abort();
		listening = null;
		if (held === null) return;
		held = null;
		done();
	}
	function take(key: K) {
		held = key;
		let pulled = false;
		/** Near the top or bottom of the screen the page comes along, once the row was moved that way. */
		const creep = () => {
			if (held !== key || !listening) return;
			const speed = y < 110 ? y - 110 : y > innerHeight - 150 ? y - innerHeight + 150 : 0;
			pulled ||= Math.abs(y - startY) > SLIP;
			if (speed && pulled && Math.sign(speed) === Math.sign(y - startY)) {
				scrollBy({ top: speed / 7, behavior: 'instant' });
				follow(key, y);
			}
			requestAnimationFrame(creep);
		};
		requestAnimationFrame(creep);
	}
	function press(e: PointerEvent, key: K) {
		if (e.button || !e.isPrimary) return;
		stop();
		[pointer, startX, startY, y] = [e.pointerId, e.clientX, e.clientY, e.clientY];
		listening = new AbortController();
		const { signal } = listening;
		addEventListener('pointermove', (m) => {
			if (m.pointerId !== pointer) return;
			y = m.clientY;
			if (held !== null) follow(held, y);
			else if (Math.hypot(m.clientX - startX, y - startY) > SLIP) stop();
		}, { signal });
		for (const end of ['pointerup', 'pointercancel'] as const) addEventListener(end, (u) => u.pointerId === pointer && stop(), { signal });
		if (e.pointerType === 'mouse') return take(key);
		timer = setTimeout(() => {
			take(key);
			navigator.vibrate?.(15);
		}, HOLD);
	}

	return {
		get held() { return held; },
		/** For the handle of a row. */
		grip: (key: K) => (node: HTMLElement) => {
			const gone = new AbortController();
			const { signal } = gone;
			node.addEventListener('pointerdown', (e) => press(e, key), { signal });
			// The browser only asks this here, and only when it was there before the finger came down. Without a row in hand the page scrolls.
			node.addEventListener('touchmove', (e) => { if (held !== null && e.cancelable) e.preventDefault(); }, { signal, passive: false });
			// Holding also opens a menu on some phones.
			node.addEventListener('contextmenu', (e) => { if (listening) e.preventDefault(); }, { signal });
			// A browser drags a picture by itself, and then the row stays behind.
			node.addEventListener('dragstart', (e) => e.preventDefault(), { signal });
			return () => gone.abort();
		},
		stop
	};
}
