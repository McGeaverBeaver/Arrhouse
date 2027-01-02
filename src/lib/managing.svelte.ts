import { tasks } from './tasks.svelte.ts';
import type { Change, Managed, ManagedEpisode, Part, Sharing, Step } from './types.js';

/** What the popup shows instead of the title itself. */
export type View =
	| { name: 'pick'; part: Part; of: string }
	| { name: 'files'; part: Part; of: string; what: string; also?: Sharing[] }
	| { name: 'many'; episodes: number[]; files: number; also: Sharing[] }
	| { name: 'fix'; part: Part; of: string; also?: Sharing[] }
	| { name: 'past'; part: Part; of: string }
	| { name: 'names'; season?: number }
	| { name: 'details'; of: string; id: number; quality: number; languages: number[] }
	| { name: 'leave'; days: number }
	| { name: 'remove' | 'folder' | 'tags' | 'add' }
	| { name: 'gone'; message: string };

/** The other episodes of a season that are in the same files as these. They lose their file too. */
export function sharing(season: number, list: ManagedEpisode[], ids: number[]): Sharing[] {
	const files = new Set(list.filter((e) => e.file && ids.includes(e.id)).map((e) => e.file!.id));
	return list.filter((e) => e.file && files.has(e.file.id) && !ids.includes(e.id)).map((e) => ({ id: e.id, name: `${season ? `season ${season}` : 'specials'}, episode ${e.number}` }));
}

/** One title in Sonarr or Radarr: what is known about it, and everything that can be done to it. */
export class Managing {
	title = $state.raw<Managed | null>(null);
	problem = $state('');
	said = $state.raw<{ ok: boolean; message: string } | null>(null);
	/** The button that is working. Everything waits for it. */
	busy = $state('');
	/** Whether the page behind it has to be read again. */
	changed = false;
	/** Runs along with each new look at the title. */
	also: () => Promise<unknown> = async () => {};
	#url: string;
	#leaving = new AbortController();
	#turn = 0;

	constructor(at: string) {
		this.#url = `/manage/title/${encodeURIComponent(at)}`;
	}

	async call<T>(query: Record<string, string | number | undefined> = {}, signal = this.#leaving.signal, body?: Change): Promise<T> {
		const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString();
		const r = await fetch(this.#url + (q && `?${q}`), { signal, redirect: 'error', ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }).catch((e) => {
			throw new Error(signal.aborted ? '' : 'The site didn’t answer. Try again in a moment.', { cause: e });
		});
		const answer = await r.json().catch(() => null);
		if (!r.ok || !answer) throw new Error(answer?.message ?? 'The site didn’t answer. Try again in a moment.');
		return answer;
	}

	async load() {
		const mine = ++this.#turn;
		try {
			const now = await this.call<Managed>();
			// Another look was started in the meantime, and knows more.
			if (mine !== this.#turn) return;
			this.title = now;
			this.problem = '';
		} catch (e) {
			this.problem = words(e);
		}
	}

	/** Answers with what was done, and with nothing when it was refused. */
	async act(id: string, body: Change): Promise<string> {
		if (this.busy) return '';
		this.busy = id;
		let message = '';
		try {
			message = (await this.call<{ message: string }>({}, undefined, body)).message;
			this.changed = true;
			this.said = { ok: true, message };
		} catch (e) {
			this.said = { ok: false, message: words(e) };
		}
		// It may go on as a task, and the way to stop that has to show at once.
		void tasks.look();
		// A look that fails says so itself, and never keeps the buttons waiting.
		if (body.do !== 'remove' || !message) await Promise.allSettled([this.load(), this.also()]);
		this.busy = '';
		return message;
	}
	readonly step = (id: string, what: Step) => this.act(`step-${id}`, { do: 'download', id, what });

	// The browser has already changed these, so they go back when the change is refused.
	async tick(box: HTMLInputElement, change: (on: boolean) => Change) {
		const on = box.checked;
		if (!(await this.act('set', change(on)))) box.checked = !on;
	}
	async choose(menu: HTMLSelectElement, was: string, change: (value: string) => Change) {
		if (!(await this.act('set', change(menu.value)))) menu.value = was;
	}

	/** Looks again now and then, as long as nothing else is open. Each look starts after the last one has ended. */
	watch(quiet: () => boolean): () => void {
		let timer: ReturnType<typeof setTimeout>;
		const again = () =>
			(timer = setTimeout(async () => {
				if (this.title && !quiet() && !this.busy && document.visibilityState === 'visible') await Promise.allSettled([this.load(), this.also()]);
				if (!this.#leaving.signal.aborted) again();
			}, this.title?.downloads.length ? 10_000 : 60_000));
		again();
		return () => {
			clearTimeout(timer);
			this.#leaving.abort();
		};
	}
}
export const words = (e: unknown) => (e instanceof Error ? e.message : '');

/** When an episode is on. */
export const dayOf = (iso: string) => {
	if (!iso) return '';
	const d = new Date(iso);
	return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
};
/** How an episode stands, with the class for its color. */
export const standOf = (e: ManagedEpisode) => (e.percent !== null ? ['going', `Downloading ${e.percent}%`] : e.hasFile ? ['good', e.note] : e.note === 'Missing' ? ['warn', 'Missing'] : ['soft', e.note]);
