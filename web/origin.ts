/** Checked before anything else is loaded. The web server would stop too, but with a crash that few people can read. */
export function checkOrigin(origin = process.env.ORIGIN?.trim() ?? ''): void {
	if (/^https?:$/.test(URL.parse(origin)?.protocol ?? '')) return;
	console.error(`ORIGIN is ${origin ? `“${origin.slice(0, 200)}”, which isn’t a full address` : 'not set'}. Set it to the exact address people open, with http:// or https:// in front, such as https://home.example.com, and start again.`);
	process.exit(1);
}
