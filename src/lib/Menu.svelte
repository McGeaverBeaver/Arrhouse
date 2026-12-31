<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	/** A button with a list below it, or on a phone from the bottom of the screen. */
	let { label, says, set = false, clear, children }: {
		label: string; /** What is on the button. */ says: string; /** Whether the button stands out. */ set?: boolean;
		clear?: () => void; children: Snippet<[close: () => void]>;
	} = $props();
	const id = $props.id();
	let open = $state(false);
	let box = $state<HTMLDivElement>();
	let list = $state<HTMLDivElement>();
	let button = $state<HTMLButtonElement>();
	let menu = $state<HTMLDivElement>();
	/** From the right side of the button, when there's no room from the left. */
	let flip = $state(false);
	const stops = () => [...list!.querySelectorAll<HTMLElement>('input, a')];

	async function show() {
		flip = false;
		open = true;
		await tick();
		flip = menu!.getBoundingClientRect().right > document.documentElement.clientWidth;
		requestAnimationFrame(() => (stops().find((b) => (b instanceof HTMLInputElement ? b.checked : b.ariaCurrent)) ?? stops()[0])?.focus());
	}
	function close(back = true) {
		open = false;
		if (back) button?.focus();
	}
	/** A press on words puts the focus on what is around this menu. That is still a press in here. */
	function left(e: FocusEvent) {
		const to = e.relatedTarget as Node | null;
		if (open && to && !box?.contains(to) && !to.contains(box!)) close(false);
	}
	function key(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape' || (e.key === 'Enter' && e.target instanceof HTMLInputElement)) {
			e.preventDefault();
			return close();
		}
		const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
		// Radio buttons do this by themselves.
		if (!step || (e.target instanceof HTMLInputElement && e.target.type === 'radio')) return;
		e.preventDefault();
		const all = stops();
		all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
	}
</script>

<svelte:window onpointerdown={(e) => open && !box?.contains(e.target as Node) && close(false)} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="choose" bind:this={box} onkeydown={key} onfocusout={left}>
	<button type="button" bind:this={button} class={['says', set && 'set']} aria-expanded={open} aria-controls={id} aria-label="{label}: {says}" onclick={() => (open ? close() : show())}>
		<span>{says}</span>
		<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
	</button>
	{#if open}<button type="button" class="behind" tabindex="-1" aria-label="Close" onclick={() => close()}></button>{/if}
	<div {id} class={['menu', flip && 'flip']} bind:this={menu} role="group" aria-label={label} hidden={!open}>
		<div class="top">
			<strong>{label}</strong>
			{#if clear}<button type="button" class="txt" onclick={clear}>Clear</button>{/if}
			<button type="button" class="btn sec done" onclick={() => close()}>Done</button>
		</div>
		<div class="list" bind:this={list}>{@render children(close)}</div>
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
		.flip {
			inset: calc(100% + 6px) 0 auto auto;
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
	}
</style>
