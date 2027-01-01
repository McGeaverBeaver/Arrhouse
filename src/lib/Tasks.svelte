<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { tasks } from './tasks.svelte.ts';
	import type { TaskLine } from './types.ts';
	/** Long jobs that go on at the server: how far each one is, and a way to stop it. */
	let { start = [], about, heading = false, onend }: { /** What the page came with. */ start?: TaskLine[]; /** Only those of one title. */ about?: string; heading?: boolean; onend?: () => void } = $props();
	const list = $derived((tasks.list ?? start).filter((t) => about === undefined || t.about === about));
	let pressed = $state<number | null>(null);
	$effect(() => {
		const now = start;
		if (about === undefined) untrack(() => tasks.take(now));
	});
	onMount(() => {
		if (about !== undefined) void tasks.look();
		return tasks.watch((ended) => ended.some((t) => about === undefined || t.about === about) && onend?.());
	});
	async function press(id: number, what: 'stop' | 'clear') {
		pressed = id;
		await tasks.look({ do: what, id });
		pressed = null;
	}
</script>

{#if list.length}
	<section>
		{#if heading}<h2>Tasks</h2>{/if}
		<ul aria-label="Tasks">
			{#each list as t (t.id)}
				{const open = $derived(tasks.open(t))}
				<li>
					<div class="words">
						<strong>{t.name}</strong>
						{#if open}<progress max={t.total} value={t.total > 1 || t.state === 'waiting' ? t.done : undefined} aria-label="How far it is: {t.name}"></progress>{/if}
						<p class={t.state === 'failed' ? 'warn' : 'soft'}>{t.note}{t.who && ` · ${t.who}`}</p>
					</div>
					{#if open}<button class="btn sec" disabled={t.stopping || pressed === t.id} aria-label="Stop: {t.name}" onclick={() => press(t.id, 'stop')}>Stop</button>
					{:else}<button class="btn sec" disabled={pressed === t.id} aria-label="Take off the list: {t.name}" onclick={() => press(t.id, 'clear')}>OK</button>{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		width: 100%;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 18px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	.words {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 6px;
		overflow-wrap: anywhere;
	}
	p {
		font-size: 15px;
	}
	progress {
		width: 100%;
		height: 6px;
		accent-color: var(--acc);
	}
	button {
		flex: none;
		min-height: 44px;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
