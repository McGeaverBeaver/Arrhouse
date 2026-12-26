import { connection } from './connections.js';
import { getJson, join, ServiceError } from './http.js';
import { recent } from './recent.js';

export interface Slot { nzo_id: string; filename: string; status: string; mb: string; mbleft: string; percentage: string; timeleft: string }
export interface Queue { paused: boolean; kbpersec: string; slots: Slot[] }

async function call<T>(query: Record<string, string>): Promise<T> {
	const c = connection('sabnzbd');
	if (!c) throw new ServiceError('SABnzbd is not connected.');
	const answer = await getJson<T & { error?: string; status?: unknown }>(join(c.url, '/api', { ...query, output: 'json', apikey: c.key }), {}, 5000);
	if (answer.error) throw new ServiceError(/api key/i.test(answer.error) ? 'It answered, but it did not accept the key.' : `SABnzbd said: ${answer.error}`);
	if (answer.status === false) throw new ServiceError('SABnzbd didn’t do that. The download may be finished already.');
	return answer;
}

export const sabQueue = recent(async () => (connection('sabnzbd') ? (await call<{ queue: Queue }>({ mode: 'queue', limit: '200' })).queue : null), (q) => (q && !q.paused && q.slots.some((s) => s.status !== 'Paused') ? 10 : 30));

export const pauseAll = (paused: boolean) => call({ mode: paused ? 'pause' : 'resume' });
export const pauseOne = (id: string, paused: boolean) => call({ mode: 'queue', name: paused ? 'pause' : 'resume', value: id });
export const removeOne = (id: string) => call({ mode: 'queue', name: 'delete', value: id, del_files: '1' });
/** Puts a download in the place of another one, which moves down. */
export const moveTo = (id: string, place: string) => call({ mode: 'switch', value: id, value2: place });
