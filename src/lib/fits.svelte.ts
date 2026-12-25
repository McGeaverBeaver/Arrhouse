/** How many of someone's apps the menu has room for on this screen, or null before that is known. */
export const menu = $state<{ fits: number | null }>({ fits: null });

const WIDE = '(min-width: 900px)';

/**
 * Finds out how many apps fit. On a wide screen the rest wrap onto a line that is cut off, and this keeps the
 * keyboard away from them. On a phone the bar has a fixed number of places.
 */
export const fit = (onPhone: () => number) => (list: HTMLElement) => {
	const wide = matchMedia(WIDE);
	const look = () => {
		const apps = [...list.children] as HTMLElement[];
		const end = list.getBoundingClientRect().right + 1;
		const top = apps[0]?.offsetTop;
		let n = 0;
		if (wide.matches) while (n < apps.length && apps[n].offsetTop === top && apps[n].getBoundingClientRect().right <= end) n++;
		else n = Math.min(apps.length, onPhone());
		apps.forEach((a, i) => (a.style.visibility = i < n ? '' : 'hidden'));
		menu.fits = wide.matches ? n : onPhone();
	};
	const watch = new ResizeObserver(look);
	const watchAll = () => {
		watch.disconnect();
		for (const el of [list, ...list.children]) watch.observe(el);
		look();
	};
	const changes = new MutationObserver(watchAll);
	changes.observe(list, { childList: true });
	wide.addEventListener('change', look);
	watchAll();
	return () => {
		watch.disconnect();
		changes.disconnect();
		wide.removeEventListener('change', look);
	};
};
