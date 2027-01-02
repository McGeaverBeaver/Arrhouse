<script lang="ts">
	import Menu from './Menu.svelte';
	/** A menu in a form to choose several things from, or one of them. What it does with a choice is up to the form. */
	let { name, label, any, options, picked, many, single = false, filters = false }: {
		name: string; label: string;
		/** What it says while nothing is chosen. */
		any: string;
		options: { value: string; label: string }[]; picked: string[];
		/** What more than one is called, such as "genres". Without it they are all named. */
		many?: string; single?: boolean; /** With `single`: it leaves something out, so it stands out. */ filters?: boolean;
	} = $props();
	const boxes: HTMLInputElement[] = $state([]);
	const chosen = $derived(options.filter((o) => picked.includes(o.value)).map((o) => o.label));
	const says = $derived(!chosen.length ? any : many && chosen.length > 1 ? `${chosen.length} ${many}` : chosen.map((c, i) => (i ? c.toLowerCase() : c)).join(', '));
	function clear() {
		for (const b of boxes) if (b) b.checked = false;
		// The form hears of it the same way as of a click.
		boxes[0]?.dispatchEvent(new Event('change', { bubbles: true }));
		boxes[0]?.focus();
	}
</script>

<Menu {label} {says} set={chosen.length > 0 && (!single || (filters && !picked.includes('')))} clear={chosen.length && !single ? clear : undefined}>
	{#snippet children(close)}
		{#each options as o, i (o.value)}
			<!-- With the keyboard it stays open, so all of them can be reached. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
			<label onclick={(e) => single && e.detail > 0 && setTimeout(close)}>
				<input bind:this={boxes[i]} type={single ? 'radio' : 'checkbox'} {name} value={o.value} checked={picked.includes(o.value)} /><span>{o.label}</span>
			</label>
		{/each}
	{/snippet}
</Menu>

<style>
	label {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 48px;
		padding: 4px 12px;
		border-radius: 8px;
		font-weight: 500;
		cursor: pointer;
	}
	label:has(:focus-visible) {
		outline: 2px solid var(--ink);
		outline-offset: -2px;
	}
	label span {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	input {
		flex: none;
		width: 20px;
		height: 20px;
		margin: 0;
		outline: 0;
		accent-color: var(--acc);
	}
	@media (hover: hover) {
		label:hover {
			background: rgb(255 255 255 / 0.07);
		}
	}
	@media (min-width: 900px) {
		label {
			min-height: 42px;
			padding-right: 22px;
		}
	}
</style>
