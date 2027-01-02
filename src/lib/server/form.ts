/** Reads one text field, trimmed and cut to a sensible length. */
/** Exactly as it was sent, for what is compared with something else. Empty when it's longer. */
export const exact = (data: FormData, name: string, max: number): string => {
	const value = data.get(name);
	return typeof value === 'string' && value.length <= max ? value : '';
};
export const text = (data: FormData, name: string, max = 200): string => {
	const value = data.get(name);
	return typeof value === 'string' ? value.trim().slice(0, max) : '';
};
