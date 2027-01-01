<script lang="ts">
	import { tick } from 'svelte';
	/** A button with a few things to do behind it. */
	let { label, says = '', items, disabled = false }: { label: string; /** What's on the button. Without it there are three dots. */ says?: string; items: { name: string; bad?: boolean; press: () => void }[]; disabled?: boolean } = $props();
	let open = $state(false);
	let button = $state<HTMLButtonElement>();
	let menu = $state<HTMLDivElement>();

	async function show() {
		if (open) return menu?.hidePopover();
		menu!.showPopover();
		await tick();
		const [b, m, wide] = [button!.getBoundingClientRect(), menu!.getBoundingClientRect(), document.documentElement.clientWidth];
		// Below the button and in line with its right side, unless there's no room.
		const top = b.bottom + 6 + m.height > innerHeight - 8 ? Math.max(8, b.top - 6 - m.height) : b.bottom + 6;
		Object.assign(menu!.style, { top: `${top}px`, left: `${Math.min(Math.max(8, b.right - m.width), wide - m.width - 8)}px` });
		menu!.querySelector('button')?.focus();
	}
	function key(e: KeyboardEvent) {
		const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
		if (!step) return;
		e.preventDefault();
		const all = [...menu!.querySelectorAll('button')];
		all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length].focus();
	}
</script>

<!-- It stays where it was opened, so it goes when the page moves. -->
<svelte:window onscroll={() => open && menu?.hidePopover()} />

<button type="button" class={says ? 'btn sec' : 'dots'} bind:this={button} {disabled} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={says ? undefined : 'More'} onclick={show}>
	{#if says}{says}<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
	{:else}<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.400" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>{/if}
</button>
<div class="menu" popover="auto" role="menu" tabindex="-1" aria-label={label} bind:this={menu} onkeydown={key} ontoggle={(e) => (open = e.newState === 'open')}>
	{#each items as i (i.name)}<button type="button" role="menuitem" class={{ bad: i.bad }} onclick={() => (menu?.hidePopover(), i.press())}>{i.name}</button>{/each}
</div>

<style>
	.dots {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 8px;
	}
	.btn {
		min-height: 44px;
		padding: 0 14px;
		font-size: 15px;
	}
	.menu {
		position: fixed;
		inset: auto;
		margin: 0;
		min-width: 210px;
		max-width: calc(100vw - 16px);
		padding: 6px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--card2);
		color: var(--ink);
		box-shadow: 0 16px 48px rgb(0 0 0 / 0.6);
	}
	.menu button {
		display: block;
		width: 100%;
		min-height: 46px;
		padding: 0 12px;
		border-radius: 8px;
		text-align: left;
	}
	.bad {
		color: #ffb4a3;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	@media (hover: hover) {
		.dots:hover:enabled,
		.menu button:hover {
			background: rgb(255 255 255 / 0.12);
		}
	}
</style>
