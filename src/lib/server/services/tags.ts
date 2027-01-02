import { read, send, type Arr } from './arr.js';
import { ServiceError } from './http.js';
import { told } from './told.js';

/** Letters that are not a plain one with an accent. */
const LETTERS: Record<string, string> = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };

/** The numbers and names of these tags in Radarr or Sonarr. A new one is made first, unless it is there already. */
export async function readTags(arr: Arr, ids: number[], add: string): Promise<{ ids: number[]; names: string[] }> {
	const known = await told(read<{ id: number; label: string }[]>(arr, '/tag'));
	if (!ids.every((id) => known.some((t) => t.id === id))) throw new ServiceError('One of these tags isn’t there anymore. Close this and open it again.');
	const label = add.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[łøđðıßæœþ]/g, (c) => LETTERS[c]!).trim().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '').slice(0, 40);
	if (add.trim() && !label) throw new ServiceError('Use letters and numbers for a new tag.');
	const same = known.find((t) => t.label === label);
	const made = label ? (same ?? ((await (await told(send(arr, 'POST', '/tag', {}, { label }))).json()) as { id: number; label: string })) : null;
	const all = [...new Set([...ids, ...(made ? [made.id] : [])])];
	return { ids: all, names: all.map((id) => known.find((t) => t.id === id)?.label ?? label) };
}
