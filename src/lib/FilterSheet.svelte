<script lang="ts">
	import type { Snippet } from 'svelte';
	/** A popup with filters. They count once it closes. */
	let { title, open = $bindable(), clear, ondone, children }: { title: string; open: boolean; clear?: () => void; ondone: () => void; children: Snippet } = $props();
	let dialog = $state<HTMLDialogElement>();
	$effect(() => {
		if (open) dialog?.showModal();
		else dialog?.close();
	});
	const id = $props.id();
</script>

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby={id} onclose={() => { open = false; ondone(); }} onclick={(e) => e.target === dialog && dialog?.close()}>
	<div class="top">
		<h2 {id}>{title}</h2>
		{#if clear}<button type="button" class="txt" onclick={clear}>Clear</button>{/if}
	</div>
	<div class="in">{@render children()}</div>
	<div class="end"><button type="button" class="btn pri" onclick={() => dialog?.close()}>Show titles</button></div>
</dialog>

<style>
	.top,
	.end {
		position: sticky;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 14px 20px;
		background: var(--card);
	}
	.top {
		top: 0;
		min-height: 64px;
	}
	.end {
		bottom: 0;
		padding-bottom: calc(14px + env(safe-area-inset-bottom));
		border-top: 1px solid var(--line);
	}
	.end .btn {
		width: 100%;
	}
	h2 {
		font-size: 22px;
	}
	.in {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 24px;
		padding: 4px 20px 24px;
	}
	@media (min-width: 700px) {
		.top,
		.end {
			padding-inline: 28px;
		}
		.in {
			padding-inline: 28px;
		}
		.end .btn {
			width: auto;
			margin-left: auto;
		}
	}
</style>
