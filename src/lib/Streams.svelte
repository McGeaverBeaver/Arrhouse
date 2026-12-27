<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import type { Capacity, Watching } from './types.js';
	import Fuel from './Fuel.svelte';
	import StreamRow from './StreamRow.svelte';
	let { onlook }: { /** How many things need an admin. Only admins are told. */ onlook: (attention: number) => void } = $props();
	let now = $state.raw<{ list: Watching[]; error: string; capacity?: Capacity | null }>({ list: [], error: '' });
	let open = $state(false);
	let dialog = $state<HTMLDialogElement>();
	const count = $derived(now.list.length);

	$effect(() => {
		let gone = false;
		const look = async () => {
			if (document.visibilityState !== 'visible') return;
			const answer = await fetch('/streams', { redirect: 'error' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
			if (gone) return;
			now = answer ?? { list: [], error: 'The site didn’t answer.' };
			if (answer?.attention !== undefined) onlook(answer.attention);
		};
		void look();
		const timer = setInterval(look, open ? 15_000 : 30_000);
		document.addEventListener('visibilitychange', look);
		return () => {
			gone = true;
			clearInterval(timer);
			document.removeEventListener('visibilitychange', look);
		};
	});
	$effect(() => {
		if (open) dialog?.showModal();
		else dialog?.close();
	});
	afterNavigate(() => (open = false));
</script>

{#if count}
	<button class="count glass" aria-haspopup="dialog" aria-label="{count} watching now, show details" onclick={() => (open = true)}>
		<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 3.500v17l14-8.500z" /></svg>
		{count}<span class="word">watching</span>
	</button>
{/if}

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby="streams" onclose={() => (open = false)} onclick={(e) => e.target === dialog && (open = false)}>
	{#if open}
		<div class="all">
			<div class="top">
				<h2 id="streams">Watching now</h2>
				<button class="close" aria-label="Close" onclick={() => (open = false)}>
					<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
				</button>
			</div>
			{#if now.capacity}<Fuel of={now.capacity} />{/if}
			{#if now.error}<p class="warn">{page.data.server} can’t be read. {now.error}</p>{/if}
			{#each now.list as s (s.id)}
				<StreamRow stream={s} gauge={now.capacity?.used !== undefined} />
			{:else}
				{#if !now.error}<p class="soft">Nobody is watching right now.</p>{/if}
			{/each}
		</div>
	{/if}
</dialog>

<style>
	.count {
		position: relative;
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		min-width: 44px;
		height: 44px;
		padding: 0 9px;
		border-radius: 22px;
		font-size: 16px;
		font-weight: 600;
	}
	.count svg {
		color: var(--acc);
	}
	.word {
		display: none;
		font-weight: 500;
	}
	.all {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		padding: 16px 20px calc(20px + env(safe-area-inset-bottom));
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 12px;
	}
	.close {
		width: 44px;
		height: 44px;
		margin-right: -8px;
		display: grid;
		place-items: center;
	}
	@media (min-width: 700px) {
		.all {
			padding: 24px 32px;
		}
	}
	@media (min-width: 900px) {
		.count {
			order: 4;
			margin-left: -12px;
		}
	}
	@media (min-width: 1280px) {
		.word {
			display: inline;
		}
		.count {
			padding: 0 16px;
		}
	}
</style>
