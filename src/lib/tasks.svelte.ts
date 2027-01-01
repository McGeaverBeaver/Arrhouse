import type { TaskLine } from './types.ts';

/** Long jobs that go on at the server, for every place that shows them. Only filled in a browser, because the server's copy would be everyone's. */
class Tasks {
	/** Nothing until the first answer, or what the page came with. */
	list = $state.raw<TaskLine[] | null>(null);
	#timer: ReturnType<typeof setTimeout> | undefined;
	#watching = new Set<(ended: TaskLine[]) => void>();
	#turn = 0;
	/** The last question had no answer, so it's asked again sooner. */
	#missed = false;

	readonly open = (t: TaskLine) => t.state === 'waiting' || t.state === 'running';

	take(list: TaskLine[]) {
		const was = this.list ?? [];
		this.#turn++;
		this.list = list;
		const ended = was.filter((t) => this.open(t) && !list.some((x) => x.id === t.id && this.open(x)));
		if (ended.length) for (const tell of this.#watching) tell(ended);
		this.#next();
	}
	async look(body?: { do: 'stop' | 'clear'; id: number }): Promise<boolean> {
		const mine = ++this.#turn;
		const r = await fetch('/tasks', { redirect: 'error', ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }).then(async (r) => (r.ok ? (await r.json()).tasks : null), () => null);
		this.#missed = r === null;
		// A newer question is on its way, and knows more.
		if (r && mine === this.#turn) this.take(r);
		else this.#next();
		return r !== null;
	}
	#next() {
		clearTimeout(this.#timer);
		if (!this.#watching.size) return;
		const busy = this.list?.some(this.open);
		this.#timer = setTimeout(() => (document.visibilityState === 'visible' ? void this.look() : this.#next()), busy ? 2000 : this.#missed ? 10_000 : 30_000);
	}
	/** Keeps the list current as long as somebody looks at it. `tell` hears which ones have ended. */
	watch(tell: (ended: TaskLine[]) => void): () => void {
		this.#watching.add(tell);
		this.#next();
		return () => {
			this.#watching.delete(tell);
			this.#next();
		};
	}
}
export const tasks = new Tasks();
