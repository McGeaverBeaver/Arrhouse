<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import { Managing, words, type View } from './managing.svelte.ts';
	import type { Cleanup } from './types.js';
	import ManageSheet from './ManageSheet.svelte';
	/** What can be done with a title that is about to leave the library. */
	let { at, cover = '', line = '', days, onclose }: { at: string; cover?: string; line?: string; days: number; onclose: () => void } = $props();
	const m = new Managing(untrack(() => at));
	let view = $state.raw<View | null>(null);
	let cleanup = $state.raw<Cleanup | null>(null);
	const t = $derived(m.title);
	const going = $derived(cleanup?.state === 'queued');
	const kept = $derived(cleanup?.state === 'protected');
	/** Put back on the list it has a day at least, also when it would have gone today. */
	let back = $state(false);
	const left = $derived(back ? Math.max(1, days) : days);
	const inDays = (n: number) => `in ${n} ${n === 1 ? 'day' : 'days'}`;
	const off = $derived(m.busy !== '' || !cleanup || cleanup.fixed);
	/** The one that was leaving. PrunerrXT can have the same title more than once. */
	let copy: string | undefined;
	let trouble = $state('');
	m.also = async () => {
		try {
			const now = (await m.call<{ cleanup: Cleanup | null }>({ get: 'cleanup' })).cleanup;
			cleanup = now;
			copy ??= now?.copy;
			trouble = now ? '' : 'PrunerrXT doesn’t know this title anymore.';
		} catch (e) {
			trouble = words(e) && `PrunerrXT can’t be read. ${words(e)}`;
		}
	};
	onMount(() => {
		void m.load();
		void m.also();
		// What is open stays as it is, and only what didn't work is tried again.
		return m.watch(() => !trouble || view !== null);
	});
	function closed() {
		if (m.changed) void invalidateAll();
		onclose();
	}
</script>

{#snippet home()}
	<p class="soft">{line.charAt(0).toUpperCase() + line.slice(1)}</p>
	{#if t && (cleanup || trouble)}
		{#if trouble}<p class="warn" role="alert">{trouble}</p>{/if}
		{#if cleanup}<div class="set">
			<label class="switch"><span>{!going ? 'Not leaving' : left < 1 ? 'Leaves today' : `Leaves ${inDays(left)}`}<small>{going ? 'Turn this off to keep it' : kept ? 'It’s always kept' : `Turn this on to let it go ${inDays(Math.max(1, days))}`}</small></span><input type="checkbox" checked={going} disabled={off || kept} onchange={(e) => m.tick(e.currentTarget, (on) => ((back = true), on ? { do: 'leave', days: Math.max(1, days), copy } : { do: 'stay', copy }))} /></label>
			<label class="switch"><span>Always keep it<small>It never gets on this list again</small></span><input type="checkbox" checked={kept} disabled={off} onchange={(e) => m.tick(e.currentTarget, (on) => ({ do: 'protect', on, copy }))} /></label>
		</div>{/if}
		<div class="acts last">
			<a class="btn sec" href="/title/{at}?manage" data-sveltekit-preload-data="off">Manage {t.kind}</a>
			<button class="btn danger" disabled={m.busy !== '' || cleanup?.fixed} onclick={() => (view = { name: 'remove' })}>Delete now</button>
		</div>
	{:else if m.problem}<p class="warn" role="alert">{m.problem}</p>
	{:else}<p class="soft" role="status">One moment…</p>{/if}
{/snippet}
<ManageSheet {m} {cover} bind:view {home} href="/title/{at}" onclose={closed} />

<style>
	.set {
		width: 100%;
		border-block: 1px solid var(--line);
	}
	.set label {
		min-height: 68px;
	}
	.set label + label {
		border-top: 1px solid var(--line);
	}
	small {
		display: block;
		color: var(--soft);
		font-size: 15px;
		font-weight: 400;
	}
	.last {
		display: flex;
		width: 100%;
	}
	.last .danger {
		margin-left: auto;
	}
</style>
