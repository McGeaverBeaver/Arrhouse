<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import type { Release } from './types.js';
	/** `releases` come best first: what the service would take itself, in its own order. */
	let { releases, total, app, busy, onget }: { releases: Release[]; total: number; app: string; busy: string; onget: (r: Release) => void } = $props();

	const wide = new MediaQuery('min-width: 960px');
	type Column = 'hours' | 'name' | 'indexer' | 'size' | 'seeders' | 'language' | 'quality';
	const torrents = $derived(releases.some((r) => r.seeders !== null));
	const columns = $derived<[Column, string][]>([['hours', 'Age'], ['name', 'Name'], ['indexer', 'Indexer'], ['size', 'Size'], ...(torrents ? [['seeders', 'Seeders'] as [Column, string]] : []), ['language', 'Language'], ['quality', 'Quality']]);
	/** The way each column is most often wanted: newest, largest and best first. */
	const DOWN: Column[] = ['size', 'seeders', 'quality'];

	let words = $state('');
	let show = $state('');
	let by = $state.raw<{ column: Column; down: boolean } | null>(null);
	/** On a phone, the one that shows everything about it. */
	let open = $state<number | null>(null);

	const takes = $derived(releases.filter((r) => !r.against).length);
	const qualities = $derived([...new Map(releases.map((r) => [r.quality, r.rank]))].sort((a, b) => b[1] - a[1]).map(([name]) => name));
	const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
	const value = (r: Release, c: Column) => (c === 'size' ? r.bytes : c === 'quality' ? r.rank : c === 'seeders' ? (r.seeders ?? -1) : r[c]);
	const list = $derived.by(() => {
		const wanted = plain(words).split(' ').filter(Boolean);
		const left = releases.filter((r) => (!show || (show === 'ok' ? !r.against : r.quality === show.slice(2))) && wanted.every((w) => plain(`${r.name} ${r.indexer} ${r.language} ${r.quality}`).includes(w)));
		if (!by) return left;
		const { column, down } = by;
		return left.sort((a, b) => {
			const [x, y] = [value(a, column), value(b, column)];
			return (typeof x === 'string' ? x.localeCompare(String(y), 'en', { numeric: true }) : x - Number(y)) * (down ? -1 : 1);
		});
	});

	/** Once, then the other way around, then back to best first. */
	function sort(column: Column) {
		const first = DOWN.includes(column);
		by = by?.column !== column ? { column, down: first } : by.down === first ? { column, down: !first } : null;
	}

	let tip = $state<HTMLElement>();
	let reason = $state('');
	function explain(at: HTMLElement, r: Release) {
		if (!tip) return;
		reason = r.against;
		const box = at.getBoundingClientRect();
		// Above the middle of the screen it opens downwards, and otherwise upwards.
		const below = box.top < innerHeight / 2;
		Object.assign(tip.style, { right: `${document.documentElement.clientWidth - box.right}px`, top: below ? `${box.bottom + 6}px` : 'auto', bottom: below ? 'auto' : `${innerHeight - box.top + 6}px` });
		tip.showPopover();
	}
	const hide = () => tip?.hidePopover();
</script>

<!-- It stays where it was opened, so it goes when the list moves. -->
<svelte:window onscrollcapture={hide} />

{#snippet get(r: Release)}
	<button class={['get', !r.against && 'best']} aria-label="Download {r.name}" title="Download" disabled={busy !== ''} onclick={() => onget(r)}>
		{#if busy === `get-${r.n}`}<span class="spin"></span>
		{:else}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg>{/if}
	</button>
{/snippet}
{#snippet mark()}
	<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 2.8 20h18.4zM12 10v4.5M12 17.4v.1" /></svg>
{/snippet}

<div class="bar">
	<input type="search" placeholder="Filter by name, indexer or language" aria-label="Filter the list" autocomplete="off" bind:value={words} />
	<select aria-label="Show" bind:value={show}>
		<option value="">Everything</option>
		{#if takes && takes < releases.length}<option value="ok">What {app} would take ({takes})</option>{/if}
		{#each qualities as q (q)}<option value="q:{q}">{q}</option>{/each}
	</select>
	{#if !wide.current}
		<select aria-label="Sort" value={by?.column ?? ''} onchange={(e) => { const c = e.currentTarget.value as Column | ''; by = c ? { column: c, down: DOWN.includes(c) } : null; }}>
			<option value="">Best first</option><option value="hours">Newest first</option><option value="size">Largest first</option><option value="quality">By quality</option><option value="name">By name</option>
		</select>
	{/if}
	<p class="soft" role="status">{list.length < releases.length ? `${list.length} of ${releases.length}` : total > releases.length ? `The first ${releases.length} of ${total}` : `${total} found`}</p>
</div>

{#if !list.length}
	<p>Nothing in the list matches that.</p>
{:else if wide.current}
	<table>
		<thead>
			<tr>
				{#each columns as [id, name] (id)}
					<th class={id} aria-sort={by?.column === id ? (by.down ? 'descending' : 'ascending') : undefined}>
						<button onclick={() => sort(id)}>{name}<svg class={[by?.column === id && 'on', by?.down && 'down']} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 15 7-7 7 7" /></svg></button>
					</th>
				{/each}
				<th><span class="unseen">Download</span></th>
			</tr>
		</thead>
		<tbody>
			{#each list as r (r.n)}
				<tr>
					<td>{r.age}</td>
					<td class="name">{r.name}</td>
					<td>{r.indexer}</td>
					<td>{r.size}</td>
					{#if torrents}<td>{r.seeders ?? ''}</td>{/if}
					<td class="language">{r.language}</td>
					<td><span class="chip">{r.quality}</span></td>
					<td class="end">
						<div>
							{#if r.against}
								<button class="mark" aria-label="{app} would skip it: {r.against}" onclick={(e) => explain(e.currentTarget, r)} onfocus={(e) => explain(e.currentTarget, r)} onblur={hide} onpointerenter={(e) => e.pointerType === 'mouse' && explain(e.currentTarget, r)} onpointerleave={(e) => e.pointerType === 'mouse' && hide()}>{@render mark()}</button>
							{/if}
							{@render get(r)}
						</div>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
{:else}
	<ul>
		{#each list as r (r.n)}
			<li>
				<button class="about" aria-expanded={open === r.n} onclick={() => (open = open === r.n ? null : r.n)}>
					<span class="line"><strong>{r.quality}</strong><span>{[r.size, r.age, r.language !== 'English' && r.language].filter(Boolean).join(' · ')}</span>{#if r.against}<span class="flag">{@render mark()}<span class="unseen">{app} would skip it</span></span>{/if}</span>
					<span class="file">{r.name}</span>
					{#if open === r.n}
						<span class="soft">{[r.indexer, r.language, r.seeders !== null && `${r.seeders} seeders`].filter(Boolean).join(' · ')}</span>
						{#if r.against}<span class="against">{app} would skip it: {r.against}</span>{/if}
					{/if}
				</button>
				{@render get(r)}
			</li>
		{/each}
	</ul>
{/if}
<div class="tip" popover="auto" bind:this={tip} aria-hidden="true"><strong>{app} would skip it</strong>{reason}</div>

<style>
	.bar {
		width: 100%;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 8px;
		align-items: center;
	}
	.bar input,
	.bar p {
		grid-column: 1 / -1;
	}
	.bar input,
	.bar select {
		min-width: 0;
		width: 100%;
		min-height: 44px;
		padding: 0 12px;
		border: 1px solid #55555b;
		border-radius: 8px;
		background: var(--bg);
		color: var(--ink);
		font: inherit;
	}
	.bar input::placeholder {
		color: #929296;
		opacity: 1;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	table {
		width: 100%;
		border-collapse: separate;
		border-spacing: 0;
		font-size: 15px;
		line-height: 1.35;
	}
	th {
		position: sticky;
		top: 0;
		z-index: 1;
		padding: 0 16px 0 0;
		background: var(--card);
		border-bottom: 1px solid var(--line);
		text-align: left;
		white-space: nowrap;
	}
	th button {
		min-height: 40px;
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-weight: 600;
		color: var(--soft);
	}
	th button:hover,
	th[aria-sort] button {
		color: var(--ink);
	}
	th svg {
		visibility: hidden;
	}
	th svg.on {
		visibility: visible;
	}
	th svg.down {
		transform: rotate(180deg);
	}
	td {
		padding: 3px 16px 3px 0;
		border-bottom: 1px solid var(--line);
		white-space: nowrap;
		color: #cfcfcf;
	}
	.name {
		width: 100%;
		white-space: normal;
		overflow-wrap: anywhere;
	}
	td.name {
		color: var(--ink);
	}
	td.language {
		white-space: normal;
		max-width: 150px;
	}
	.chip {
		padding: 2px 8px;
		border-radius: 5px;
		background: var(--card2);
		color: var(--ink);
		font-weight: 600;
	}
	.end {
		padding-right: 0;
	}
	.end div {
		display: flex;
		justify-content: flex-end;
		align-items: center;
	}
	.mark,
	.get {
		flex: none;
		width: 36px;
		height: 36px;
		display: grid;
		place-items: center;
		border-radius: 8px;
	}
	.mark,
	.flag {
		color: var(--warn);
	}
	.get.best {
		background: var(--ink);
		color: var(--bg);
	}
	tbody tr:hover {
		background: rgb(255 255 255 / 0.04);
	}
	.get:not(.best, :disabled):hover {
		background: rgb(255 255 255 / 0.16);
	}
	.tip {
		position: fixed;
		inset: auto;
		margin: 0;
		max-width: 380px;
		padding: 12px 14px;
		border: 1px solid #55555b;
		border-radius: 10px;
		background: var(--card2);
		color: var(--ink);
		font-size: 15px;
		line-height: 1.4;
		overflow-wrap: anywhere;
	}
	.tip strong {
		display: block;
		color: var(--warn);
	}
	ul {
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 10px;
		border-top: 1px solid var(--line);
	}
	li .get {
		width: 44px;
		height: 44px;
	}
	li .get:not(.best) {
		background: var(--card2);
	}
	.about {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 1px;
		padding: 9px 0;
		text-align: left;
		line-height: 1.4;
	}
	.line {
		display: flex;
		align-items: center;
		gap: 8px;
		white-space: nowrap;
	}
	.line > span:not(.flag) {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.flag {
		flex: none;
		display: grid;
	}
	.file {
		font-size: 15px;
		color: var(--soft);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	[aria-expanded='true'] .file {
		white-space: normal;
		overflow-wrap: anywhere;
		color: var(--ink);
	}
	.against {
		font-size: 15px;
		color: var(--warn);
		overflow-wrap: anywhere;
	}
	.unseen {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.spin {
		width: 18px;
		height: 18px;
		border: 3px solid currentColor;
		border-top-color: transparent;
		border-radius: 50%;
	}
	@media (prefers-reduced-motion: no-preference) {
		.spin {
			animation: turn 0.9s linear infinite;
		}
		@keyframes turn {
			to {
				transform: rotate(1turn);
			}
		}
	}
	@media (min-width: 960px) {
		.bar {
			grid-template-columns: minmax(0, 360px) 260px 1fr;
		}
		.bar input,
		.bar p {
			grid-column: auto;
		}
		.bar p {
			text-align: right;
		}
	}
</style>
