import { connection } from './connections.js';
import { getJson, join, ServiceError } from './http.js';
import { recent } from './recent.js';
import { minutes, pace, type Downloader } from './slots.js';

const MB = 1048576;

interface Queue { paused: boolean; kbpersec: string; slots: { nzo_id: string; filename: string; status: string; mb: string; mbleft: string; percentage: string; timeleft: string }[] }

async function call<T>(query: Record<string, string>): Promise<T> {
	const c = connection('sabnzbd');
	if (!c) throw new ServiceError('SABnzbd is not connected.');
	const answer = await getJson<T & { error?: string; status?: unknown }>(join(c.url, '/api', { ...query, output: 'json', apikey: c.key }), {}, 5000);
	if (answer.error) throw new ServiceError(/api key/i.test(answer.error) ? 'It answered, but it did not accept the key.' : `SABnzbd said: ${answer.error}`);
	if (answer.status === false) throw new ServiceError('SABnzbd didn’t do that. The download may be finished already.');
	return answer;
}

export const sabnzbd: Downloader = {
	queue: recent(async () => {
		if (!connection('sabnzbd')) return null;
		const { queue } = await call<{ queue: Queue }>({ mode: 'queue', limit: '200' });
		return {
			paused: queue.paused,
			speed: Number(queue.kbpersec ?? 0) * 1024,
			slots: queue.slots.map((s) => ({
				id: s.nzo_id, download: s.nzo_id, name: s.filename, state: s.status === 'Paused' ? 'paused' : s.status === 'Downloading' ? 'downloading' : 'waiting',
				size: Number(s.mb) * MB, left: Number(s.mbleft) * MB, percent: Number(s.percentage), minutes: minutes(s.timeleft)
			}))
		};
	}, pace),
	pauseAll: (paused) => call({ mode: paused ? 'pause' : 'resume' }),
	pauseOne: (id, paused) => call({ mode: 'queue', name: paused ? 'pause' : 'resume', value: id }),
	removeOne: (id) => call({ mode: 'queue', name: 'delete', value: id, del_files: '1' }),
	moveTo: (id, place) => call({ mode: 'switch', value: id, value2: place })
};
