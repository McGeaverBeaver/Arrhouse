/**
 * What a measured connection means for watching. The browser notes how much arrived in every quarter of a second, and
 * here a player is played through on top of that: it fills its buffer with what the connection could bring, and
 * empties it at the pace of a movie. So a connection with dips is judged by whether they'd be noticed.
 */

/** How many results an admin can see at once. */
export const SHOW = [5, 10, 25, 50, 100] as const;
/** From worst to best. */
export const RATINGS = [
	{ name: 'Potato', color: '#ff9d8a', line: 'Movies will keep stopping on this connection.' },
	{ name: 'Shaky', color: '#f5ad6b', line: 'Expect some pauses, even in HD.' },
	{ name: 'Okay', color: '#f2c879', line: 'HD should play fine. 4K will likely pause.' },
	{ name: 'Good', color: '#b9d894', line: 'HD and most 4K should play smoothly.' },
	{ name: 'Superb', color: '#8fd3a5', line: 'Even the biggest 4K movies should play without a pause.' }
] as const;

/** Average Mbps, of the larger files of each kind. */
export const KINDS = [
	{ name: 'HD', about: 'Most movies and shows', mbps: 10 },
	{ name: '4K', about: 'Sharper, on a big TV', mbps: 40 },
	{ name: 'Biggest 4K files', about: 'Full disc quality', mbps: 85 }
] as const;
export type Plays = 'Smooth' | 'Some pauses' | 'Keeps stopping' | 'Won’t play';

/** Milliseconds in one step of the measurement. */
export const STEP = 250;
/** The most that is sent: at once first, as fast as it goes, and then at a steady pace. */
export const BURST = { ms: 5000, bytes: 100_000_000 };
export const STEADY = { ms: 9000, mbps: 90 };
export const STEADY_BYTES = (STEADY.mbps * 1e6 * STEADY.ms) / 8000;
export const SECONDS = 16;

export interface Measured {
	/** Mbps in every step of the burst, and of the steady part. */
	burst: number[];
	steady: number[];
	/** Milliseconds until the first byte of a stream. */
	wait: number;
	/** Response times, at rest and during the stream. */
	idle: number[];
	busy: number[];
}
export interface Outcome {
	level: number;
	plays: Plays[];
	/** Mbps, milliseconds, seconds. */
	speed: number; slowest: number; idle: number; busy: number; start: number;
	pauses: number; pausesIn: string;
}

export const median = (list: number[]) => {
	const s = list.toSorted((a, b) => a - b);
	return s.length ? (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2 : 0;
};

/** Scenes differ. Every ten seconds of a movie average to 1, and the busiest take half as much again. */
const SCENE = [0.7, 0.8, 1, 1.5, 1.4, 1, 0.8, 0.7, 1.1, 1];
const WATCHED = 120;
/** Seconds of the movie a player wants before it starts, and again after a pause. */
const READY = 3;
/** Seconds it reads ahead at most. */
const AHEAD = 40;

/** Two minutes of a movie of so many Mbps on this connection. */
export function play(line: number[], wait: number, mbps: number): { start: number; pauses: number; stopped: number } {
	const step = STEP / 1000;
	let at = 0, buffer = 0, playing = false, start = 0, pauses = 0, stopped = 0;
	for (let i = 0; at < WATCHED && i < (WATCHED * 6) / step; i++) {
		// What is read ahead belongs to later scenes, but over a few seconds that evens out.
		const need = mbps * SCENE[Math.floor(at) % SCENE.length];
		if (buffer < AHEAD) buffer += ((line[i % line.length] || 0) * step) / need;
		if (!playing && buffer >= READY) {
			playing = true;
			if (!start) start = (i + 1) * step + wait / 1000;
		}
		if (playing) {
			if (buffer >= step) {
				buffer -= step;
				at += step;
			} else {
				playing = false;
				pauses++;
			}
		}
		if (!playing && start) stopped += step;
	}
	// It never got far enough.
	const share = at < WATCHED ? 1 : stopped / (stopped + WATCHED);
	return { start: start || Infinity, pauses, stopped: share };
}

const how = (p: ReturnType<typeof play>): Plays => (p.stopped > 0.5 ? 'Won’t play' : p.stopped > 0.3 ? 'Keeps stopping' : p.pauses || p.start > 10 ? 'Some pauses' : 'Smooth');

export function judge(m: Measured): Outcome {
	// Getting up to speed takes a moment, which says nothing about the rest.
	const settled = m.burst.length > 4 ? m.burst.slice(2) : m.burst;
	const speed = median(settled.length ? settled : m.steady);
	// In the steady part it was the server that held back, not the connection, wherever everything asked for arrived.
	const paced = (i: number) => median(m.steady.slice(Math.max(0, i - 2), i + 3)) >= STEADY.mbps * 0.9 && m.steady[i] >= STEADY.mbps * 0.5;
	const steady = m.steady.map((mbps, i) => (paced(i) ? Math.max(mbps, speed) : mbps));
	const line = [...settled, ...steady];
	if (!line.length) line.push(0);
	const played = KINDS.map((k) => play(line, m.wait, k.mbps));
	const plays = played.map(how);
	const smooth = plays.findIndex((p) => p !== 'Smooth');
	const level = smooth === -1 ? 4 : smooth === 2 ? 3 : smooth === 1 ? 2 : plays[0] === 'Some pauses' ? 1 : 0;
	// Told about the best kind that plays, or else about HD.
	const about = Math.max(0, (smooth === -1 ? KINDS.length : smooth) - 1);
	/** Over a whole second, because less is only noise. */
	const seconds = line.length < 4 ? [median(line)] : line.slice(3).map((_, i) => (line[i] + line[i + 1] + line[i + 2] + line[i + 3]) / 4);
	return {
		level, plays, speed, slowest: Math.min(speed, ...seconds), idle: median(m.idle), busy: median(m.busy.length ? m.busy : m.idle),
		start: Math.min(played[about].start, 999), pauses: Math.min(played[about].pauses, 999), pausesIn: KINDS[about].name
	};
}

const round = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1));
export const mbps = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} Gbps` : `${round(n)} Mbps`);
export const stats = (o: Outcome): { name: string; value: string }[] => [
	{ name: 'Speed', value: mbps(o.speed) },
	{ name: 'Slowest second', value: mbps(o.slowest) },
	{ name: 'Response time', value: `${Math.round(o.idle)} ms` },
	{ name: 'Response while streaming', value: `${Math.round(o.busy)} ms` },
	{ name: 'Time to start playing', value: o.start >= 60 ? 'Over a minute' : `${o.start.toFixed(1)} seconds` },
	{ name: 'Pauses in two minutes', value: `${o.pauses || 'None'} in ${o.pausesIn === 'Biggest 4K files' ? '4K' : o.pausesIn}` }
];
