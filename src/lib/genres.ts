/** A colour for each genre, by TMDB's numbers. */
const TONES: Record<number, string> = {
	28: '#e0533d', 12: '#c98a1b', 16: '#2f8fd0', 35: '#d9772b', 80: '#5b6bd6', 99: '#3f9a63', 18: '#c2487f', 10751: '#c9a227', 14: '#3aa3b8', 36: '#a9713a',
	27: '#a3323a', 10402: '#7d58d1', 9648: '#6a4bb0', 10749: '#d0527c', 878: '#3b7ddd', 10770: '#8a8f99', 53: '#7a7f8c', 10752: '#8f4a3a', 37: '#b5793a',
	10759: '#e0533d', 10762: '#c9a227', 10763: '#8a8f99', 10764: '#d0527c', 10765: '#3b7ddd', 10766: '#c2487f', 10767: '#7d58d1', 10768: '#8f4a3a'
};
export const toneOf = (id: number) => TONES[id] ?? '#8a8f99';
