<script lang="ts">
	import type { Named } from './browse.ts';
	/** Finds studios, channels, people or keywords by name, and keeps the ones that were picked. */
	let { name, label, what, value, single = false, most = 10, changed }: { name: string; label: string; what: 'studio' | 'keyword' | 'person' | 'channel'; value: Named[]; single?: boolean; most?: number; /** Hears how many there are after each change. */ changed?: (count: number) => void } = $props();
	const key = $derived(JSON.stringify(value));
	let picked = $derived(JSON.parse(key) as Named[]);
	let q = $state('');
	/** There are few channels, so the best known show before anything is typed. */
	let asked = $state(false);
	let found = $state.raw<{ q: string; list: Named[]; failed: boolean } | null>(null);
	$effect(() => {
		const typed = q.trim();
		if (typed.length < (what === 'channel' ? (asked ? 0 : 1) : 2)) return void (found = null);
		const stop = new AbortController();
		const timer = setTimeout(async () => {
			const list = await fetch(`/browse/find?${new URLSearchParams({ what, q: typed })}`, { redirect: 'error', signal: stop.signal }).then((r) => (r.ok ? (r.json() as Promise<Named[]>) : null), () => null);
			if (!stop.signal.aborted) found = { q: typed, list: list ?? [], failed: !list };
		}, typed ? 350 : 0);
		return () => {
			clearTimeout(timer);
			stop.abort();
		};
	});
	const others = $derived(found?.list.filter((n) => !picked.some((p) => p.id === n.id)) ?? []);
	function pick(n: Named) {
		picked = single ? [n] : [...picked, n];
		q = '';
		asked = false;
		changed?.(picked.length);
	}
	function drop(n: Named) {
		picked = picked.filter((x) => x.id !== n.id);
		changed?.(picked.length);
	}
</script>

<div class="field">
	<label for="find-{name}">{label}</label>
	{#if picked.length}
		<div class="some">
			{#each picked as p (p.id)}
				<button type="button" class="chip" aria-label="Remove {p.name}" onclick={() => drop(p)}>{p.name}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
				<input type="hidden" {name} value="{p.id}-{p.name}" />
			{/each}
		</div>
	{/if}
	{#if picked.length < (single ? 1 : most)}<input onfocus={() => (asked = true)} id="find-{name}" type="search" bind:value={q} placeholder="Search" autocomplete="off" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), others[0] && pick(others[0]))} />{/if}
	{#if others.length}
		<div class="some">{#each others as n (n.id)}<button type="button" class="chip new" onclick={() => pick(n)}>{n.name}</button>{/each}</div>
	{:else if found}<small role="status">{found.failed ? 'That didn’t work. Try again in a moment.' : 'Nothing found.'}</small>{/if}
</div>

<style>
	.some {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chip {
		min-height: 40px;
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 4px 14px;
		border: 1px solid var(--acc);
		border-radius: 99px;
		font-size: 15px;
		text-align: left;
		overflow-wrap: anywhere;
	}
	.new {
		border-color: var(--line);
		background: var(--card2);
	}
</style>
