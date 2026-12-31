<script lang="ts">
	/** A small chart of columns. What matters is in the colour of the site, the rest is grey. */
	interface Column { name: string; tick: string; value: number; on: boolean }
	let { label, of, unit }: { label: string; of: Column[]; unit: (n: number) => string } = $props();
	const top = $derived(Math.max(1, ...of.map((c) => c.value)));
	let at = $state<number | null>(null);
</script>

<!-- The numbers are in the table below for whoever can't point at a column. -->
<div class="chart" aria-hidden="true" onpointerleave={(e) => e.pointerType === 'mouse' && (at = null)}>
	{#each of as c, i (i)}
		<div role="presentation" class={['slot', { at: at === i }]} onpointerenter={() => (at = i)} onpointerdown={() => (at = i)}>
			<div class="room"><span class={{ on: c.on }} style:height="{(c.value / top) * 100}%"></span></div>
			<small>{c.tick}</small>
		</div>
	{/each}
	{#if at !== null && of[at]}
		<p class="tip" style:--at="{((at + 0.5) / of.length) * 100}%"><strong>{unit(of[at].value)}</strong> {of[at].name}</p>
	{/if}
</div>
<div class="hidden"><table>
	<caption>{label}</caption>
	<tbody>{#each of as c, i (i)}<tr><th scope="row">{c.name}</th><td>{unit(c.value)}</td></tr>{/each}</tbody>
</table></div>

<style>
	.chart {
		position: relative;
		display: flex;
	}
	.slot {
		flex: 1;
		min-width: 0;
	}
	.room {
		display: flex;
		align-items: flex-end;
		justify-content: center;
		height: 120px;
		padding: 0 2px;
		border-bottom: 1px solid var(--line);
	}
	.room span {
		width: 100%;
		max-width: 24px;
		border-radius: 4px 4px 0 0;
		background: #5a5a62;
	}
	.room .on {
		background: var(--acc);
	}
	.at .room {
		background: rgb(255 255 255 / 0.06);
	}
	small {
		display: block;
		height: 24px;
		padding-top: 4px;
		font-size: 13px;
		text-align: center;
		white-space: nowrap;
		color: var(--soft);
	}
	/* The first and last hour stay inside the chart. */
	.slot:first-child small {
		width: max-content;
		min-width: 100%;
	}
	.slot:not(:first-child) small {
		display: flex;
		justify-content: center;
	}
	.tip {
		position: absolute;
		bottom: calc(100% + 6px);
		left: clamp(90px, var(--at), 100% - 90px);
		width: max-content;
		max-width: 180px;
		padding: 8px 12px;
		border-radius: 10px;
		background: var(--card2);
		font-size: 14px;
		line-height: 1.35;
		text-align: center;
		transform: translateX(-50%);
		pointer-events: none;
		z-index: 1;
	}
	.tip strong {
		display: block;
		font-size: 16px;
	}
	.hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
