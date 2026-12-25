export function gigabytes(bytes: number): string {
	const gb = bytes / 1e9;
	if (gb >= 1000) return `${(gb / 1000).toFixed(1)} TB`;
	if (gb >= 10) return `${Math.round(gb)} GB`;
	return gb >= 0.95 ? `${gb.toFixed(1)} GB` : `${Math.max(1, Math.round(gb * 1000))} MB`;
}
