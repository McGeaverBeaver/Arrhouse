/** Reads one text field, trimmed and cut to a sensible length. */
export const text = (data: FormData, name: string, max = 200): string => {
	const value = data.get(name);
	return typeof value === 'string' ? value.trim().slice(0, max) : '';
};
