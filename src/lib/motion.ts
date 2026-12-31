/** How the posters behind the sign-in page lie and move: degrees, degrees, and per cent of the usual speed. */
export interface Motion { angle: number; depth: number; speed: number }
/** The ones from the library, and the drawn ones. Each has its own look. */
export type Wall = 'posters' | 'drawn';

export const USUAL: Record<Wall, Motion> = {
	posters: { angle: 11, depth: 0, speed: 100 },
	drawn: { angle: -9, depth: 38, speed: 100 }
};
/** Up to here both walls were seen to fill the corners, from 320 to 3440 wide and upright too. */
export const RANGE: Record<keyof Motion, [least: number, most: number, step: number]> = { angle: [-20, 20, 1], depth: [0, 45, 1], speed: [20, 300, 10] };

/** Three whole numbers within their range, or null. */
export function motionOf(values: unknown[]): Motion | null {
	const [angle, depth, speed] = values.map((v) => (typeof v === 'string' && /^-?\d{1,3}$/.test(v) ? Number(v) : NaN));
	const motion = { angle, depth, speed };
	return values.length === 3 && Object.entries(RANGE).every(([name, [least, most]]) => motion[name as keyof Motion] >= least && motion[name as keyof Motion] <= most) ? motion : null;
}
export const written = (m: Motion) => `${m.angle} ${m.depth} ${m.speed}`;
export const readMotion = (wall: Wall, saved: string): Motion => motionOf(saved.split(' ')) ?? USUAL[wall];
export const motionStyle = (m: Motion) => `--angle: ${m.angle}deg; --depth: ${m.depth}deg; --speed: ${m.speed / 100}`;
