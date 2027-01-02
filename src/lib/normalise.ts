/** Makes spelling differences not matter: accents, punctuation, and harbour or harbor. */
export function normalise(text: string): string {
	return text
		.normalize('NFKD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/['’`]/g, '')
		.replace(/&/g, ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.replace(/(\p{L}{2,})our\b/gu, '$1or')
		.trim();
}
