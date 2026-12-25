import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_SECRET, CONFIG_DIR } from './env.js';

function loadKey(): Buffer {
	let source: Buffer;
	if (APP_SECRET) {
		if (APP_SECRET.length < 32) throw new Error('APP_SECRET must be at least 32 characters long.');
		source = Buffer.from(APP_SECRET);
	} else {
		const file = join(CONFIG_DIR, 'secret.key');
		if (!existsSync(file)) writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' });
		source = readFileSync(file);
	}
	return Buffer.from(hkdfSync('sha256', source, 'arrhouse', 'saved-keys', 32));
}
const key = loadKey();

export function encrypt(text: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key, iv);
	const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function decrypt(sealed: string): string {
	const raw = Buffer.from(sealed, 'base64');
	const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
	decipher.setAuthTag(raw.subarray(12, 28));
	return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

export const token = () => randomBytes(32).toString('base64url');
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
