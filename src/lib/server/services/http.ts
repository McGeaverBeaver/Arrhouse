/** A failure with a sentence that can be shown to an admin. */
export class ServiceError extends Error {
	/** The status and message the service itself gave, when it answered. */
	constructor(message: string, readonly status = 0, readonly detail = '', options?: ErrorOptions) {
		super(message, options);
	}
}

/** Far more than any app has to say. Without it, an answer that never ends would fill the memory. */
const MOST = 256e6;
function capped(response: Response, url: URL): Response {
	if (!response.body) return response;
	let size = 0;
	const { status, statusText, headers } = response;
	const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
		transform(part, out) {
			if ((size += part.length) > MOST) throw new ServiceError(`The answer from ${url.host} was too long.`);
			out.enqueue(part);
		}
	}));
	return new Response(body, { status, statusText, headers });
}

export async function request(url: URL, headers: Record<string, string>, timeout = 8000, init: Pick<RequestInit, 'method' | 'body'> = {}): Promise<Response> {
	let response: Response;
	try {
		// Redirects are not followed, so a key is never sent on to another address.
		response = capped(await fetch(url, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(timeout) }), url);
	} catch (error) {
		throw new ServiceError(explain(error, url), 0, '', { cause: error });
	}
	if (response.ok) return response;
	const detail = (await response.text().catch(() => '')).slice(0, 2000);
	const fail = (message: string) => new ServiceError(message, response.status, detail);
	if (response.status === 401 || response.status === 403) throw fail('It answered, but it did not accept the key.');
	// Sonarr and the like can live under a path, and send whoever leaves it out there.
	const to = URL.parse(response.headers.get('location') ?? '', url);
	if (response.status >= 300 && response.status < 400 && to?.host === url.host && to.pathname !== url.pathname && to.pathname.endsWith(url.pathname))
		throw fail(`Its address ends with ${to.pathname.slice(0, -url.pathname.length)}. Add that to the address.`);
	if (response.status >= 300 && response.status < 400)
		throw fail('It sent us to another page, usually a login page. Use the direct address on your network instead.');
	if (response.status === 404) throw fail('Something answered, but not this service. Check the address and port.');
	throw fail(`It answered with an error (${response.status}).`);
}

export async function getJson<T>(url: URL, headers: Record<string, string>, timeout?: number): Promise<T> {
	const response = await request(url, { accept: 'application/json', ...headers }, timeout);
	const text = await response.text();
	try {
		return JSON.parse(text) as T;
	} catch {
		throw new ServiceError('Something answered, but not this service. Check the address and port.');
	}
}

export function explain(error: unknown, url: URL): string {
	const cause = (error as { cause?: { code?: unknown; name?: unknown } } | undefined)?.cause;
	if ((error instanceof Error && error.name === 'TimeoutError') || cause?.name === 'TimeoutError') return `Nothing answered at ${url.host} in time.`;
	// Not always text: what the browser's own errors have there is a number.
	const code = String(cause?.code ?? '');
	if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `The name ${url.hostname} could not be found. Check the address.`;
	if (code === 'ECONNREFUSED') return `Nothing is listening at ${url.host}. Check the port, and that the service is running.`;
	if (code.includes('CERT') || code.includes('SSL') || code.includes('SELF_SIGNED')) return `The security certificate at ${url.host} was not accepted.`;
	return `Could not reach ${url.host}.`;
}

/** Whether a name is one for the internet, and not for inside the house. */
export const isPublicName = (host: string) => /\.[a-z][a-z\d-]+\.?$/i.test(host) && !/\.(local|localdomain|lan|home|internal|intranet|arpa)\.?$/i.test(host);
/** Whether an address that came from somebody else is out on the internet. One with a port is taken for something inside the house. */
export const isPublicHost = (url: URL) => isPublicName(url.hostname) && !url.port;

/** Joins a path to a saved address, keeping any base path such as /sonarr. */
export function join(base: string, path: string, query: Record<string, string> = {}): URL {
	const url = new URL(base.replace(/\/+$/, '') + path);
	for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
	return url;
}
