import type { Motion, Wall } from './motion.ts';

/** What the sign-in page shows of the site. Appearance sends it to its preview while someone is still choosing. */
export interface Look {
	name: string;
	welcome: boolean;
	tagline: string;
	hint: string | null;
	logo: string;
	background: string | null;
	/** Posters from the library, which go before the background. */
	wall: string[] | null;
	motion: Record<Wall, Motion>;
}

/** The words under the ways to sign in, until an admin writes others. */
export const usualHint = (both: boolean, server: string) => both ? `Not sure? Choose ${server}, with the account you watch with.` : 'Use the account you watch with.';

const MOST = 850_000;
const WIDEST = 2560;

/**
 * Makes a picture small enough to send, in the browser. A photo from a phone is many times what the server takes, and
 * it can say where it was taken. Null when the browser can't read it.
 */
export async function shrink(file: File): Promise<File | null> {
	const picture = await createImageBitmap(file).catch(() => null);
	if (!picture) return null;
	const scale = Math.min(1, WIDEST / Math.max(picture.width, picture.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.max(1, Math.round(picture.width * scale));
	canvas.height = Math.max(1, Math.round(picture.height * scale));
	const on = canvas.getContext('2d');
	if (!on) return null;
	on.fillStyle = '#111113';
	on.fillRect(0, 0, canvas.width, canvas.height);
	on.drawImage(picture, 0, 0, canvas.width, canvas.height);
	picture.close();
	// Not every browser can write WebP.
	for (const quality of [0.88, 0.75, 0.6, 0.4]) {
		const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
		if (small && (small.size <= MOST || quality === 0.4)) return new File([small], file.name, { type: 'image/jpeg' });
	}
	return null;
}

/** As text, because the site's rules only let pictures come from itself or stand in the page. */
export const inPage = (file: File) =>
	new Promise<string>((done, failed) => {
		const reader = new FileReader();
		reader.onload = () => done(String(reader.result));
		reader.onerror = () => failed(reader.error);
		reader.readAsDataURL(file);
	});
