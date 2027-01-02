import sharp from 'sharp';
import { expect, it } from 'vitest';
import { whiteLogo } from '../src/lib/server/logos.ts';

/** Logos of channels in white, on a dark card. */
const draw = (inside: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100">${inside}</svg>`)).png().toBuffer();
/** How much of a pixel is seen, and how bright it is. */
async function look(logo: Buffer | null, ...at: [number, number][]) {
	const { data, info } = await sharp(logo!).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
	return at.map(([x, y]) => { const i = (y * info.width + x) * 4; return data[i + 3] ? (data[i] > 200 ? 'white' : 'grey') : 'nothing'; });
}

it('cuts letters out of a tile, whichever of the two is light', async () => {
	// A bar stands for a letter, and a ring has something in the middle again.
	for (const [tile, letter] of [['#d0021b', '#fff'], ['#fff', '#111'], ['#111', '#fff']]) {
		const logo = await whiteLogo(await draw(`<rect x="10" y="10" width="120" height="80" fill="${tile}"/><rect x="40" y="30" width="60" height="40" fill="${letter}"/><rect x="60" y="42" width="20" height="16" fill="${tile}"/><rect x="170" y="10" width="100" height="80" fill="${tile}"/>`));
		expect(await look(logo, [5, 5], [20, 20], [50, 35], [70, 50], [200, 50])).toEqual(['nothing', 'white', 'nothing', 'white', 'white']);
	}
});
it('leaves nothing out of letters that stand side by side in two colors', async () => {
	const logo = await whiteLogo(await draw('<rect x="10" y="10" width="60" height="80" fill="#000"/><rect x="70" y="10" width="60" height="80" fill="#ffd400"/><circle cx="220" cy="50" r="30" fill="#fff"/>'));
	expect(await look(logo, [40, 50], [100, 50], [220, 50], [160, 50])).toEqual(['white', 'white', 'white', 'nothing']);
});
it('takes a shine for a part of the shape', async () => {
	const logo = await whiteLogo(await draw('<defs><radialGradient id="g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#222"/></radialGradient></defs><circle cx="150" cy="50" r="45" fill="url(#g)"/>'));
	expect(await look(logo, [150, 50], [115, 50])).toEqual(['white', 'white']);
});
it('has nothing for a picture that is only a full rectangle', async () => {
	expect(await whiteLogo(await draw('<rect width="300" height="100" fill="#d0021b"/>'))).toBeNull();
	expect(await whiteLogo(await draw(''))).toBeNull();
});
