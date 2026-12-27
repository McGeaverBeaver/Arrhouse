/** How full the gauge is, in a word and a colour. A stream that counts has its speed in the same colour. */
export function level(left: number) {
	if (left >= 50) return { word: 'Lots available', color: '#8fd3a5' };
	return left >= 20 ? { word: 'Some available', color: '#f2c879' } : { word: 'Almost empty', color: '#ff9d8a' };
}
