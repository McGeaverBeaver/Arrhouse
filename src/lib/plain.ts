/** A plain click opens the preview. Opening in a new tab still goes to the page. */
export function plain(e: MouseEvent): boolean {
	if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return false;
	e.preventDefault();
	return true;
}
