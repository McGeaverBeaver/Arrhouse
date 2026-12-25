import { ServiceError } from './http.js';

/** The services explain a refusal themselves. That says more than its number. */
export async function told<T>(work: Promise<T>): Promise<T> {
	try {
		return await work;
	} catch (error) {
		if (!(error instanceof ServiceError) || !error.status || error.status === 401 || error.status === 403) throw error;
		// Only the start of the answer is kept, so it can be too short to read as a whole.
		const said = error.detail.match(/"(?:message|errorMessage|error)":\s*("(?:[^"\\]|\\.)*")/)?.[1];
		throw said ? new ServiceError((JSON.parse(said) as string).slice(0, 300), error.status) : error;
	}
}
