<script lang="ts">
	import { page } from '$app/state';
	import type { Managing } from './managing.svelte.ts';
	import Remove from './Remove.svelte';
	import Why from './Why.svelte';
	/** The downloads of a title, and what is wrong with them. */
	let { m }: { m: Managing } = $props();
	const t = $derived(m.title!);
	const off = $derived(m.busy !== '');
</script>

{#each t.problems.filter((p) => m.busy !== `step-${p.id}`) as p (p.id)}
	<div class="going">
		<div><strong>{p.title}</strong>{#if p.back}<p class="warn">{p.back}</p>{/if}<p class={p.likely ? 'good' : 'warn'}>{p.reason}</p><Why problem={p} /></div>
		<div class="acts">
			{#if p.waiting && page.data.queue}<button class={['btn', p.likely ? 'pri' : 'sec']} disabled={off} onclick={() => m.step(p.id, 'import')}>Complete import</button><a class="btn sec" href="/activity/pick?id={p.id}">Pick the right {p.id.startsWith('sonarr') ? 'show' : 'movie'}</a>{/if}
			{#if p.canRetry && p.waiting}<Remove title={p.title} what="Get another release" ask="Delete it and get another" words press={() => m.step(p.id, 'again')} />
			{:else if p.canRetry}<button class="btn sec" disabled={off} onclick={() => m.step(p.id, 'again')}>Get another release</button>{/if}
			<Remove title={p.title} what={p.waiting ? 'Delete download' : 'Remove'} words press={() => m.step(p.id, 'remove')} />
		</div>
	</div>
{/each}
{#each t.downloads.slice(0, 3) as d (d.id)}
	<div class="going">
		<div><strong>{d.title}</strong><p class="soft">{d.percent}% · {d.note}</p></div>
		<div class="acts">
			{#if d.canPause}<button class="btn sec" disabled={off} onclick={() => m.step(d.id, d.paused ? 'resume' : 'pause')}>{d.paused ? 'Resume' : 'Pause'}</button>{/if}
			{#if d.canMove}<button class="btn sec" disabled={off} onclick={() => m.step(d.id, 'up')}>Move up</button>{/if}
			{#if d.canRetry}<Remove title={d.title} what="Another copy" words press={() => m.step(d.id, 'again')} />{/if}
			<Remove title={d.title} words press={() => m.step(d.id, 'remove')} />
		</div>
	</div>
{/each}
{#if t.downloads.length > 3}{#if page.data.queue}<a class="txt" href="/activity">See all {t.downloads.length} in Activity</a>{:else}<p class="soft">And {t.downloads.length - 3} more downloads.</p>{/if}{/if}

<style>
	.going {
		width: 100%;
		display: grid;
		gap: 10px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	@media (min-width: 900px) {
		.going {
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
		}
		:global(dialog) .going {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
