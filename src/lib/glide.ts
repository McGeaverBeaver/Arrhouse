const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let hovered: HTMLElement | null = null;

// ---- What the mouse is doing, for all rows together.

/** How long the wheel has to rest before something else may take it. */
const REST = 350;
/** After this long the page isn't on its way any more, and the wheel is for what is under the mouse. */
const PAUSE = 550;
let pageMoved = -PAUSE;
let mouse = { x: 0, y: 0 };
/** Where the mouse was when the page last moved. */
let left = mouse;
/** The mouse was moved since then, so what is under it was pointed at, and didn't just come by. */
let pointed = false;
/**
 * The wheel was pressed, so it is about the page: rolling it scrolls the page, and so does moving the mouse away
 * from where it was pressed. That lasts while it is held. After a click it lasts until the next one, as in Windows,
 * or until nothing scrolled for a moment, because nobody remembers that they clicked.
 */
let paging: { x: number; y: number; by: number; held: boolean; used: boolean; link: boolean; rolled: number } | null = null;
/** Nearer than this to where the wheel was pressed, moving the mouse does nothing. */
const NEAR = 15;
let over: ReturnType<typeof setTimeout>;
function endIn(ms: number) {
	clearTimeout(over);
	over = setTimeout(stopPaging, ms);
}

function stopPaging() {
	clearTimeout(over);
	paging = null;
	document.documentElement.classList.remove('paging');
}
/** Scrolls the page faster the further the mouse is from where the wheel was pressed. */
function drift() {
	const mine = paging;
	let last = performance.now();
	let y = scrollY;
	const go = (now: number) => {
		if (!mine || paging !== mine || !mine.by) return;
		const speed = Math.sign(mine.by) * Math.min(4000, Math.max(0, Math.abs(mine.by) - NEAR) * 7);
		const next = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, y + (speed * Math.min(50, now - last)) / 1000));
		if (next !== y && !mine.held) endIn(1500);
		y = next;
		last = now;
		scrollTo({ top: y, behavior: 'instant' });
		requestAnimationFrame(go);
	};
	requestAnimationFrame(go);
}

function watchMouse(): () => void {
	const off = new AbortController();
	const quiet = { capture: true, passive: true, signal: off.signal };
	addEventListener('scroll', (e) => {
		// The rows themselves scroll too.
		if (e.target !== document) return;
		pageMoved = performance.now();
		left = mouse;
		pointed = false;
	}, quiet);
	addEventListener('pointermove', (e) => {
		if (e.pointerType !== 'mouse') return;
		mouse = { x: e.screenX, y: e.screenY };
		// A hand on the wheel is never quite still.
		if (Math.hypot(mouse.x - left.x, mouse.y - left.y) > 10) pointed = true;
	}, quiet);
	let ending = false;
	addEventListener('pointerdown', (e) => {
		ending = paging !== null && !paging.held;
		if (ending) {
			// This click only ends it.
			stopPaging();
			e.stopPropagation();
			return;
		}
		const at = e.target as Element;
		if (e.pointerType !== 'mouse' || e.button !== 1 || at.closest('dialog, input, textarea, select')) return;
		// Posters fill the page, so a click on one is about scrolling too. Other links open a tab as always.
		paging = { x: e.clientX, y: e.clientY, by: 0, held: true, used: false, link: at.closest('a') !== null && !at.closest('.row'), rolled: 0 };
	}, quiet);
	addEventListener('pointermove', (e) => {
		if (!paging || e.pointerType !== 'mouse' || paging.link) return;
		// It was let go where the page couldn't see it.
		if (paging.held && !(e.buttons & 4)) return stopPaging();
		const by = e.clientY - paging.y;
		// Going somewhere else after rolling means that the page is where they wanted it.
		if (!paging.held && paging.rolled && performance.now() - paging.rolled > 200 && Math.hypot(e.clientX - paging.x, by) > 40) return stopPaging();
		// Someone who rolls the wheel doesn't mean the small moves of their hand.
		if (!paging.by && (Math.abs(by) < NEAR || paging.used)) return;
		const still = !paging.by;
		paging.by = by || 0.1;
		paging.used = true;
		document.documentElement.classList.add('paging');
		if (still) drift();
	}, quiet);
	addEventListener('wheel', (e) => {
		if (!paging) return;
		paging.used = true;
		paging.by = 0;
		paging.rolled = performance.now();
		// Where the mouse is now, so that only a move from here counts.
		paging.x = e.clientX;
		paging.y = e.clientY;
		if (!paging.held) endIn(1500);
	}, quiet);
	// Once the page has the wheel it keeps it, until the wheel rests.
	addEventListener('wheel', (e) => {
		if (!e.defaultPrevented) pageMoved = performance.now();
	}, { passive: true, signal: off.signal });
	// Chrome on Windows has its own way of scrolling after a wheel click, which ends as soon as the wheel is rolled.
	addEventListener('mousedown', (e) => {
		if (ending || (paging && e.button === 1)) e.preventDefault();
	}, { capture: true, signal: off.signal });
	addEventListener('mouseup', (e) => {
		if (ending) {
			ending = false;
			return swallow(e.button ? 'auxclick' : 'click');
		}
		if (e.button !== 1 || !paging) return;
		if (paging.used || !paging.link) swallow('auxclick');
		if (paging.used || paging.link) return stopPaging();
		paging.held = false;
		endIn(4000);
		document.documentElement.classList.add('paging');
	}, quiet);
	addEventListener('keydown', stopPaging, quiet);
	addEventListener('blur', (e) => e.target === window && stopPaging(), quiet);
	return () => {
		off.abort();
		stopPaging();
	};
}
let rows = 0;
let unwatch = () => {};

/** Ignores the click that comes right after letting go. */
function swallow(kind: 'click' | 'auxclick') {
	const ignore = (e: Event) => {
		e.preventDefault();
		e.stopPropagation();
	};
	addEventListener(kind, ignore, { capture: true, once: true });
	setTimeout(() => removeEventListener(kind, ignore, { capture: true }), 0);
}

/** A wheel turns in even steps. Two fingers on a trackpad start small, and should scroll the page as they do anywhere. */
function isWheel(e: WheelEvent) {
	if (e.deltaMode !== 0) return true;
	const turn = Math.abs((e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0);
	return e.deltaX === 0 && turn >= 15 && turn % 15 === 0;
}

// ---- One row.

/** Moves a row by whole posters, so none is left cut off at the start. */
export function step(row: HTMLElement, by: 1 | -1, posters = Infinity) {
	const [a, b] = row.children as unknown as HTMLElement[];
	if (!a || !b) return;
	const wide = b.offsetLeft - a.offsetLeft;
	const n = Math.min(posters, Math.max(1, Math.floor(row.clientWidth / wide) - 1));
	const from = row.scrollLeft / wide;
	const at = by > 0 ? Math.floor(from + 0.05) : Math.ceil(from - 0.05);
	row.scrollTo({ left: (at + by * n) * wide, behavior: still() ? 'auto' : 'smooth' });
}

/** Lets a row of posters be moved with the mouse wheel, by dragging, and with the arrow keys. */
export function glide(row: HTMLElement) {
	const off = new AbortController();
	const { signal } = off;
	const max = () => row.scrollWidth - row.clientWidth;

	if (!rows++) unwatch = watchMouse();

	// The wheel moves the row under the mouse. Pressed, or on the way down the page, it moves the page.
	let target = 0;
	let moved = -REST;
	const wheel = (e: WheelEvent) => {
		if (e.ctrlKey || e.shiftKey || paging || e.buttons & 4 || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || max() < 2) return;
		const now = performance.now();
		const going = now - moved < REST;
		if (!going && (now - pageMoved < (pointed ? REST : PAUSE) || !isWheel(e))) return;
		const by = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * row.clientWidth : e.deltaY;
		if (!going) target = row.scrollLeft;
		const next = Math.max(0, Math.min(max(), target + by));
		if (Math.abs(next - target) < 1) {
			// At its end the row holds on for a moment, so the page doesn't jump, and then lets go.
			if (going) e.preventDefault();
			return;
		}
		e.preventDefault();
		moved = now;
		target = next;
		// Small moves are smooth already.
		row.scrollTo({ left: target, behavior: Math.abs(by) < 40 || still() ? 'auto' : 'smooth' });
	};
	row.addEventListener('wheel', wheel, { passive: false, signal });

	// Dragging with a mouse. Fingers already scroll the row.
	let drag: { x: number; left: number; moved: boolean; lastX: number; lastAt: number; speed: number } | null = null;
	row.addEventListener('pointerdown', (e) => {
		if (e.pointerType !== 'mouse' || e.button || max() < 2) return;
		drag = { x: e.clientX, left: row.scrollLeft, moved: false, lastX: e.clientX, lastAt: e.timeStamp, speed: 0 };
	}, { signal });
	addEventListener('pointermove', (e) => {
		if (!drag || e.pointerType !== 'mouse') return;
		if (!e.buttons) return end(e);
		if (!drag.moved) {
			if (Math.abs(e.clientX - drag.x) < 6) return;
			drag.moved = true;
			row.classList.add('dragging');
		}
		const gap = e.timeStamp - drag.lastAt;
		if (gap > 0) drag.speed = (e.clientX - drag.lastX) / gap;
		drag.lastX = e.clientX;
		drag.lastAt = e.timeStamp;
		row.scrollTo({ left: drag.left - (e.clientX - drag.x), behavior: 'instant' });
	}, { signal });
	const end = (e: PointerEvent) => {
		if (!drag) return;
		const { moved, speed, lastAt } = drag;
		drag = null;
		if (!moved) return;
		row.classList.remove('dragging');
		// Pressing the mouse focused a poster. The arrow keys should move the row after a drag.
		if (row.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
		// Letting go of a drag isn't a click on the poster under the pointer.
		swallow('click');
		if (e.timeStamp - lastAt < 60 && Math.abs(speed) > 0.3 && !still()) row.scrollBy({ left: -speed * 220, behavior: 'smooth' });
	};
	addEventListener('pointerup', end, { signal });
	addEventListener('pointercancel', end, { signal });
	row.addEventListener('dragstart', (e) => e.preventDefault(), { signal });

	// Arrow keys move the row under the pointer, or go from poster to poster once one has the focus.
	row.addEventListener('pointerenter', () => (hovered = row), { signal });
	row.addEventListener('pointerleave', () => {
		if (hovered === row) hovered = null;
	}, { signal });
	addEventListener('keydown', (e) => {
		if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		const by = e.key === 'ArrowRight' ? 1 : -1;
		const at = document.activeElement;
		if (at?.closest('input, select, textarea, dialog')) return;
		if (at && row.contains(at)) {
			const li = at.closest('li');
			const next = (by > 0 ? li?.nextElementSibling : li?.previousElementSibling)?.querySelector('a');
			e.preventDefault();
			next?.focus({ preventScroll: true });
			next?.closest('li')?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
		} else if (hovered === row) {
			e.preventDefault();
			step(row, by, 2);
		}
	}, { signal });

	return () => {
		off.abort();
		if (!--rows) unwatch();
		if (hovered === row) hovered = null;
	};
}
