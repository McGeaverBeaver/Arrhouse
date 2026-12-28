const PIECE = 64 * 1024;

/**
 * A picture for anyone who asks. It goes out in pieces of the one copy in memory, and the next one waits until the last
 * was taken. A Response of the whole picture would copy it for each visitor, also for those who never read it.
 */
export function sendPicture(bytes: Buffer, type: string, more: Record<string, string> = {}): Response {
	let at = 0;
	const body = new ReadableStream<Uint8Array>(
		{
			pull(to) {
				to.enqueue(bytes.subarray(at, (at += PIECE)));
				if (at >= bytes.length) to.close();
			}
		},
		{ highWaterMark: 0 }
	);
	return new Response(body, { headers: { 'content-type': type, 'content-length': String(bytes.length), 'cache-control': 'public, max-age=31536000, immutable', ...more } });
}
