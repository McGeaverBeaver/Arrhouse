/** Screens of iPhones and iPads: width, height and pixels per point. Without a picture of exactly this size, an iPhone opens the app with a white flash. */
export const SCREENS = [
	[375, 667, 2], [414, 736, 3], [375, 812, 3], [414, 896, 2], [414, 896, 3], [390, 844, 3], [428, 926, 3], [393, 852, 3], [430, 932, 3], [402, 874, 3], [420, 912, 3], [440, 956, 3],
	[744, 1133, 2], [768, 1024, 2], [810, 1080, 2], [820, 1180, 2], [834, 1194, 2], [834, 1210, 2], [1024, 1366, 2], [1032, 1376, 2]
] as const;
export const launchName = ([w, h, dots]: (typeof SCREENS)[number]) => `start-${w * dots}x${h * dots}.png`;
