import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setSetting } from './db.js';
import { CONFIG_DIR } from './env.js';

const file = join(CONFIG_DIR, 'logo');
export const MAX_LOGO = 2_000_000;

/** Goes by the file's contents, not its name. */
export function imageType(bytes: Uint8Array): string | null {
	const head = Buffer.from(bytes.subarray(0, 1024));
	if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
	if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
	if (head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
	if (/^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--(?:(?!-->)[\s\S])*-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head.toString('utf8'))) return 'image/svg+xml';
	return null;
}

export function saveLogo(bytes: Uint8Array) {
	writeFileSync(file, bytes);
	setSetting('logo_version', String(Date.now()));
}
export function removeLogo() {
	rmSync(file, { force: true });
	setSetting('logo_version', '');
}
/** For a restore: written before anything else changes, so there is room for it, and put in place after. */
export function prepareLogo(bytes: Uint8Array | null) {
	const ready = `${file}.new`;
	if (bytes) writeFileSync(ready, bytes);
	return {
		/** The rest is done by then, so a site without its logo is better than one that stops halfway. */
		use() {
			try {
				if (bytes) renameSync(ready, file);
				else rmSync(file, { force: true });
				setSetting('logo_version', bytes ? String(Date.now()) : '');
			} catch (error) {
				console.error('The logo from the backup could not be put in place:', error instanceof Error ? error.message : error);
				setSetting('logo_version', '');
				rmSync(ready, { force: true });
			}
		},
		drop: () => rmSync(ready, { force: true })
	};
}
export function readLogo(): Buffer | null {
	try {
		return readFileSync(file);
	} catch {
		return null;
	}
}
