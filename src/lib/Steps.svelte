<script lang="ts">
	import type { Status } from './types.js';
	let { status }: { status: Status } = $props();
	const did = (i: number) => i + 1 < status.step || status.step === 4 || (landing && i === 2);
	const now = (i: number) => i + 1 === status.step && !did(i);
	/** The file is there, and it only has to show up in the library. */
	const landing = $derived(status.state === 'approved' && status.step === 3);
	const names = $derived(['Requested', 'Approved', landing ? 'Downloaded' : 'Downloading', 'Ready']);
</script>

<ol>
	{#each names as name, i (name)}
		<li class={[did(i) && 'did', now(i) && 'now']} aria-current={now(i) ? 'step' : undefined}>
			<span class="dot">{#if did(i)}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500" /></svg>{/if}</span>{name}
		</li>
	{/each}
</ol>

<style>
	ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
	}
	li {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--soft);
	}
	li::before {
		content: '';
		position: absolute;
		top: 11px;
		right: 50%;
		width: 100%;
		height: 2px;
		background: var(--line);
	}
	li:first-child::before {
		display: none;
	}
	.did::before,
	.now::before,
	.did .dot {
		background: var(--acc);
	}
	.dot {
		position: relative;
		z-index: 1;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--line);
		display: grid;
		place-items: center;
		color: var(--on-acc);
	}
	.now .dot {
		background: var(--ink);
		box-shadow: 0 0 0 3px var(--acc);
	}
	.now,
	.did {
		color: var(--ink);
	}
	@media (max-width: 380px) {
		li {
			font-size: 12px;
		}
	}
</style>
