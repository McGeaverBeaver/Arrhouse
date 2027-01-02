// @ts-nocheck It replaces a part of the language.
// Loaded into the app under test: its clock is off by CLOCK_SHIFT milliseconds, so a test doesn't have to wait for a Friday.
const shift = Number(process.env.CLOCK_SHIFT) || 0;
if (shift) {
	const Real = Date;
	globalThis.Date = class extends Real {
		constructor(...args) { args.length ? super(...args) : super(Real.now() + shift); }
		static now() { return Real.now() + shift; }
	};
}
