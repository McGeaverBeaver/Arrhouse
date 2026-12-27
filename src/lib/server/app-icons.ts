import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { launchName, SCREENS } from '../launch.js';
import { getSetting } from './db.js';
import { logo as siteLogo } from './logo.js';

const BACKGROUND = '#111113';

interface Shape { width: number; height: number; /** The room for the logo. */ box: (w: number, h: number) => number }
const fit = (width: number, height: number) => (w: number, h: number) => Math.min(width / w, height / h);
/** Android cuts this one into a circle or another shape, so the logo's corners stay inside a circle. */
const insideCircle = (across: number) => (w: number, h: number) => across / Math.hypot(w, h);

const SHAPES: Record<string, Shape> = {
	'192.png': { width: 192, height: 192, box: fit(166, 166) },
	'512.png': { width: 512, height: 512, box: fit(442, 442) },
	'round-192.png': { width: 192, height: 192, box: insideCircle(158) },
	'round-512.png': { width: 512, height: 512, box: insideCircle(420) },
	'apple.png': { width: 180, height: 180, box: fit(146, 146) },
	...Object.fromEntries(SCREENS.map((s) => {
		const [width, height] = [s[0] * s[2], s[1] * s[2]];
		return [launchName(s), { width, height, box: fit(width * 0.42, width * 0.42) }];
	}))
};

/** Changes with the logo, so phones and Cloudflare never keep an old icon. */
export const iconVersion = () => getSetting('logo_version') || 'arrhouse';

/** The logo without empty edges, and the colour that belongs behind it. */
async function prepare(bytes: Buffer) {
	const whole = await sharp(bytes, { density: 300, limitInputPixels: 50_000_000 }).rotate().resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }).ensureAlpha().png().toBuffer();
	// Only its outermost edge may be see-through, which happens when a drawing doesn't end on a whole pixel.
	const [{ channels }, { width, height }] = await Promise.all([sharp(whole).stats(), sharp(whole).metadata()]);
	if (channels[3].mean > 250) {
		// A picture with its own background, so that colour carries on to the edges.
		const [r, g, b] = await sharp(whole).extract({ left: Math.min(3, width - 1), top: Math.min(3, height - 1), width: 1, height: 1 }).raw().toBuffer();
		return { logo: whole, behind: { r, g, b } };
	}
	return { logo: await sharp(whole).trim().png().toBuffer().catch(() => whole), behind: BACKGROUND };
}

async function draw(bytes: Buffer, { width, height, box }: Shape) {
	const { logo, behind } = await prepare(bytes);
	const size = await sharp(logo).metadata();
	const scale = box(size.width, size.height);
	const small = await sharp(logo).resize(Math.max(1, Math.round(size.width * scale)), Math.max(1, Math.round(size.height * scale)), { fit: 'fill' }).toBuffer();
	return sharp({ create: { width, height, channels: 3, background: behind } }).composite([{ input: small, gravity: 'centre' }]).png().toBuffer();
}

/** Without its word, which nobody could read at this size. */
const own = () => readFile(join(process.cwd(), 'build/client/arrhouse-mark.svg')).catch(() => readFile('static/arrhouse-mark.svg'));
const drawn = new Map<string, Promise<Buffer>>();

export function appIcon(name: string): Promise<Buffer> | null {
	if (!Object.hasOwn(SHAPES, name)) return null;
	const key = `${iconVersion()}/${name}`;
	let icon = drawn.get(key);
	if (!icon) {
		// Icons of an earlier logo are of no use.
		for (const old of drawn.keys()) if (!old.startsWith(`${iconVersion()}/`)) drawn.delete(old);
		const logo = siteLogo.read();
		icon = (logo ? draw(logo, SHAPES[name]) : Promise.reject(new Error('no logo'))).catch(async () => draw(await own(), SHAPES[name]));
		drawn.set(key, icon);
		icon.catch(() => drawn.delete(key));
	}
	return icon;
}
