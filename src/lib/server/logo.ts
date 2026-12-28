import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { getSetting, setSetting } from './db.js';
import { CONFIG_DIR } from './env.js';

export const MAX_LOGO = 2_000_000;
export const MAX_BACKGROUND = 3_000_000;

/** Goes by the file's contents, not its name. */
export function imageType(bytes: Uint8Array): string | null {
	const head = Buffer.from(bytes.subarray(0, 1024));
	if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
	if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
	if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
	if (/^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--(?:(?!-->)[\s\S])*-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head.toString('utf8'))) return 'image/svg+xml';
	return null;
}

/** A picture of the site itself: a file in the config folder, and a setting that changes with it and is empty without one. */
function kept(name: string) {
	const file = join(CONFIG_DIR, name);
	const ready = `${file}.new`;
	const version = `${name}_version`;
	/** Anyone may ask for it, so it isn't read again each time. */
	let held: { version: string; bytes: Buffer } | null = null;
	/** Beside the one in use, so a full disk never leaves half a picture, nor something that fills it further. */
	const write = (bytes: Uint8Array) => {
		try {
			writeFileSync(ready, bytes);
		} catch (error) {
			try {
				rmSync(ready, { force: true });
			} catch {
				// What went wrong first says more.
			}
			throw error;
		}
	};
	return {
		save(bytes: Uint8Array) {
			write(bytes);
			renameSync(ready, file);
			setSetting(version, String(Date.now()));
		},
		remove() {
			rmSync(file, { force: true });
			setSetting(version, '');
		},
		/** Its address, which changes with it, or null without one. */
		address: () => (getSetting(version) ? `/${name}?v=${getSetting(version)}` : null),
		read(): Buffer | null {
			const now = getSetting(version);
			if (held?.version !== now) held = null;
			try {
				if (now) held ??= { version: now, bytes: readFileSync(file) };
			} catch {
				// It is gone, and the site does without.
			}
			return held?.bytes ?? null;
		},
		/** For a restore: written before anything else changes, so there is room for it, and put in place after. */
		prepare(bytes: Uint8Array | null) {
			if (bytes) write(bytes);
			return {
				/** The rest is done by then, so a site without this picture is better than one that stops halfway. */
				use() {
					try {
						if (bytes) renameSync(ready, file);
						else rmSync(file, { force: true });
						setSetting(version, bytes ? String(Date.now()) : '');
					} catch (error) {
						console.error(`The ${name} from the backup could not be put in place:`, error instanceof Error ? error.message : error);
						setSetting(version, '');
						rmSync(ready, { force: true });
					}
				},
				drop: () => rmSync(ready, { force: true })
			};
		}
	};
}
export const logo = kept('logo');
/** Behind the sign-in page. Anyone can see it. */
export const background = kept('background');

/** Large enough for a big screen. Drawn again, so what a camera writes in a photo, such as where it was taken, is gone. */
export function drawBackground(bytes: Uint8Array): Promise<Uint8Array | null> {
	const mine = drawing.then(() => draw(bytes));
	drawing = mine.catch(() => {});
	return mine;
}
/** One at a time, and no bigger than what a phone makes, because a big one takes a few hundred megabytes for a moment. */
let drawing: Promise<unknown> = Promise.resolve();
async function draw(bytes: Uint8Array): Promise<Uint8Array | null> {
	const type = imageType(bytes);
	if (!type || type === 'image/svg+xml') return null;
	const picture = sharp(bytes, { limitInputPixels: 52_000_000 }).rotate().resize(2560, 2560, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#111113' });
	for (const quality of [80, 60, 35]) {
		const drawn = await picture.clone().webp({ quality }).toBuffer().catch(() => null);
		if (!drawn || drawn.length <= MAX_BACKGROUND) return drawn;
	}
	return null;
}
