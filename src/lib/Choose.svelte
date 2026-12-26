<script lang="ts">
	/** A menu in a form to choose several things from, or one of them. What it does with a choice is up to the form. */
	let { name, label, any, options, picked, many, single = false }: {
		name: string; label: string;
		/** What it says while nothing is chosen. */
		any: string;
		options: { value: string; label: string }[]; picked: string[];
		/** What more than one is called, such as "genres". Without it they are all named. */
		many?: string; single?: boolean;
	} = $props();
	const id = $props.id();
	let open = $state(false);
	let box = $state<HTMLDivElement>();
	let button = $state<HTMLButtonElement>();
	const chosen = $derived(options.filter((o) => picked.includes(o.value)).map((o) => o.label));
	const says = $derived(!chosen.length ? any : many && chosen.length > 1 ? `${chosen.length} ${many}` : chosen.map((c, i) => (i ? c.toLowerCase() : c)).join(', '));
	const boxes = () => [...box!.querySelectorAll('input')];

	function show() {
		open = true;
		requestAnimationFrame(() => (boxes().find((b) => b.checked) ?? boxes()[0])?.focus());
	}
	function close(back = true) {
		open = false;
		if (back) button?.focus();
	}
	function clear() {
		for (const b of boxes()) b.checked = false;
		// The form hears of it the same way as of a click.
		boxes()[0]?.dispatchEvent(new Event('change', { bubbles: true }));
		boxes()[0]?.focus();
	}
	function key(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			return close();
		}
		if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
			e.preventDefault();
			return close();
		}
		const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
		// Radio buttons do this by themselves.
		if (!step || single) return;
		e.preventDefault();
		const all = boxes();
		all[(all.indexOf(document.activeElement as HTMLInputElement) + step + all.length) % all.length]?.focus();
	}
</script>

<svelte:window onpointerdown={(e) => open && !box?.contains(e.target as Node) && close(false)} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="choose" bind:this={box} onkeydown={key} onfocusout={(e) => open && e.relatedTarget && !box?.contains(e.relatedTarget as Node) && close(false)}>
	<button type="button" bind:this={button} class={['says', chosen.length && !single && 'set']} aria-expanded={open} aria-controls={id} aria-label="{label}: {says}" onclick={() => (open ? close() : show())}>
		<span>{says}</span>
		<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
	</button>
	{#if open}<button type="button" class="behind" tabindex="-1" aria-label="Close" onclick={() => close()}></button>{/if}
	<div {id} class="menu" role="group" aria-label={label} hidden={!open}>
		<div class="top">
			<strong>{label}</strong>
			{#if chosen.length && !single}<button type="button" class="txt" onclick={clear}>Clear</button>{/if}
			<button type="button" class="btn sec done" onclick={() => close()}>Done</button>
		</div>
		<div class="list">
			{#each options as o (o.value)}
				<!-- With the keyboard it stays open, so all of them can be reached. -->
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
				<label onclick={(e) => single && e.detail > 0 && setTimeout(close)}>
					<input type={single ? 'radio' : 'checkbox'} {name} value={o.value} checked={picked.includes(o.value)} /><span>{o.label}</span>
				</label>
			{/each}
		</div>
	</div>
</div>

<style>
	.choose {
		position: relative;
		min-width: 0;
	}
	.says {
		width: 100%;
		min-height: 48px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 0 12px 0 14px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--card);
		font-weight: 550;
		text-align: left;
	}
	.says span {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.says svg {
		flex: none;
		color: var(--soft);
	}
	.says[aria-expanded='true'] svg {
		rotate: 180deg;
	}
	.set {
		border-color: var(--acc);
	}
	/* On a phone it comes up from the bottom, over the bar with the tabs. */
	.behind {
		position: fixed;
		z-index: 7;
		inset: 0;
		background: rgb(0 0 0 / 0.6);
	}
	.menu {
		position: fixed;
		z-index: 8;
		inset: auto 0 0;
		padding: 12px 8px calc(12px + env(safe-area-inset-bottom));
		border-radius: 18px 18px 0 0;
		background: var(--card2);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 16px;
		min-height: 48px;
		padding: 0 12px 8px;
	}
	.top strong {
		margin-right: auto;
		font-size: 19px;
	}
	.list {
		max-height: 60vh;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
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
		.behind,
		.done,
		.top strong {
			display: none;
		}
		.menu {
			position: absolute;
			z-index: 4;
			inset: calc(100% + 6px) auto auto 0;
			min-width: max(100%, 210px);
			max-width: 340px;
			padding: 6px;
			border: 1px solid var(--line);
			border-radius: 12px;
			box-shadow: 0 16px 48px rgb(0 0 0 / 0.6);
		}
		.top {
			min-height: 0;
			padding: 0 12px;
		}
		.list {
			width: max-content;
			min-width: 100%;
			max-width: 326px;
			max-height: min(420px, 55vh);
		}
		label {
			min-height: 42px;
			padding-right: 22px;
		}
	}
</style>
