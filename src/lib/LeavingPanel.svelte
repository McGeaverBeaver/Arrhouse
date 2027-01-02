<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount, untrack } from 'svelte';
	import { Managing, type View } from './managing.svelte.ts';
	import type { Cleanup } from './types.js';
	import ManageSheet from './ManageSheet.svelte';
	/** What can be done with a title that is about to leave the library. */
	let { at, cover = '', line = '', days, onclose }: { at: string; cover?: string; line?: string; days: number; onclose: () => void } = $props();
	const m = new Managing(untrack(() => at));
	let view = $state.raw<View | null>(null);
	let cleanup = $state.raw<Cleanup | null>(null);
	const t = $derived(m.title);
	const off = $derived(m.busy !== '' || !cleanup || cleanup.fixed);
	m.also = async () => void (cleanup = (await m.call<{ cleanup: Cleanup | null }>({ get: 'cleanup' })).cleanup);
	onMount(() => {
		void m.load();
		void m.also();
		return m.watch(() => true);
	});
	function closed() {
		if (m.changed) void invalidateAll();
		onclose();
	}
</script>

{#snippet home()}
	<p class="soft">{line.charAt(0).toUpperCase() + line.slice(1)}</p>
	{#if t && cleanup}
		<div class="set">
			<label class="switch"><span>{days < 1 ? 'Leaves today' : `Leaves in ${days} ${days === 1 ? 'day' : 'days'}`}<small>Turn this off to keep it</small></span><input type="checkbox" checked={cleanup.state === 'queued'} disabled={off} onchange={(e) => m.tick(e.currentTarget, (on) => (on ? { do: 'leave', days: Math.max(1, days) } : { do: 'stay' }))} /></label>
			<label class="switch"><span>Always keep it<small>It never gets on this list again</small></span><input type="checkbox" checked={cleanup.state === 'protected'} disabled={off} onchange={(e) => m.tick(e.currentTarget, (on) => ({ do: 'protect', on }))} /></label>
		</div>
		<div class="acts last">
			<a class="btn sec" href="/title/{at}?manage" data-sveltekit-preload-data="off">Manage {t.kind}</a>
			<button class="btn danger" disabled={off} onclick={() => (view = { name: 'remove' })}>Delete now</button>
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
