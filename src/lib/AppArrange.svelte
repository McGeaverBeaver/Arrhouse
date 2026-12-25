<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import AppIcon from './AppIcon.svelte';
	import { keep } from './keep.ts';
	import type { AppGroup, Tile } from './types.js';
	/** Groups of apps, to drag about. Someone does this for their own Apps page, or an admin for the one everybody starts with. */
	let { groups, own = false, everyone = false, said }: {
		groups: AppGroup<Pick<Tile, 'id' | 'name' | 'icon'> & { away: boolean }>[];
		/** They arranged it before, so there is a way back. */
		own?: boolean;
		everyone?: boolean;
		said?: string;
	} = $props();

	/** One list, in which a heading is a row too. An app belongs to the heading above it, so dragging it past one changes its group. */
	type Line = { key: string; id: number; name: string };
	const apps = $derived(new Map(groups.flatMap((g) => g.tiles).map((t) => [t.id, t])));
	const nameOf = (l: Line) => (l.id ? apps.get(l.id)!.name : l.name || 'Group without a name');
	let made = 0;
	const heading = (name = ''): Line => ({ key: `g${++made}`, id: 0, name });
	const start = () => (groups.length ? groups : [{ name: '', tiles: [] }]).flatMap((g) => [heading(g.name), ...g.tiles.map((t) => ({ key: `a${t.id}`, id: t.id, name: '' }))]);
	let lines = $state(untrack(start));
	let away = $state(untrack(() => groups.flatMap((g) => g.tiles).filter((t) => t.away).map((t) => t.id)));
	const sent = $derived.by(() => {
		const out: { name: string; ids: number[] }[] = [];
		for (const l of lines) if (l.id) out.at(-1)!.ids.push(l.id); else out.push({ name: l.name, ids: [] });
		return JSON.stringify(out);
	});
	const headings = $derived(lines.filter((l) => !l.id));

	let list = $state<HTMLOListElement>();
	let held = $state('');
	let pointer = 0;
	let y = 0;
	let news = $state('');

	/** Moves one app. The first heading always stays on top. */
	function put(key: string, to: number) {
		const from = lines.findIndex((l) => l.key === key);
		to = Math.max(1, Math.min(lines.length - 1, to));
		if (from < 0 || from === to) return;
		const line = lines[from];
		lines = lines.toSpliced(from, 1).toSpliced(to, 0, line);
		const under = lines.slice(0, to).findLast((l) => !l.id)!;
		news = `${nameOf(line)} is number ${to - lines.indexOf(under)} in ${nameOf(under)}`;
	}
	/** Moves a whole group past the one above or below it. */
	function swap(key: string, by: -1 | 1) {
		const blocks: Line[][] = [];
		for (const l of lines) if (l.id) blocks.at(-1)!.push(l); else blocks.push([l]);
		const at = blocks.findIndex((b) => b[0].key === key);
		if (at + by < 0 || at + by >= blocks.length) return;
		[blocks[at], blocks[at + by]] = [blocks[at + by], blocks[at]];
		lines = blocks.flat();
		news = `${nameOf(blocks[at + by][0])} is group ${at + by + 1}`;
	}
	async function add() {
		const line = heading();
		lines = [...lines, line];
		await tick();
		const input = list?.querySelector<HTMLInputElement>(`[data-key="${line.key}"] input`);
		input?.focus({ preventScroll: true });
		input?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	}
	/** Its apps join the group above, or the one below when it's the first. */
	function drop(key: string) {
		const at = lines.findIndex((l) => l.key === key);
		const next = lines.findIndex((l, i) => i > at && !l.id);
		lines = at > 0 ? lines.toSpliced(at, 1) : [lines[next], ...lines.slice(1, next), ...lines.slice(next + 1)];
	}

	function follow() {
		// Where the rows will be, because they are still sliding there. The held one doesn't count.
		const at = y - list!.getBoundingClientRect().top;
		const rows = ([...list!.children] as HTMLElement[]).filter((li) => li.dataset.key !== held);
		const over = rows.findIndex((li) => at < li.offsetTop + li.offsetHeight / 2);
		put(held, over < 0 ? rows.length : over);
	}
	/** Near the top or bottom of the screen the page comes along. */
	function creep() {
		if (!held) return;
		const speed = y < 110 ? y - 110 : y > innerHeight - 150 ? y - innerHeight + 150 : 0;
		if (speed) {
			scrollBy({ top: speed / 7, behavior: 'instant' });
			follow();
		}
		requestAnimationFrame(creep);
	}
	function grab(e: PointerEvent, key: string) {
		if (e.button) return;
		e.preventDefault();
		[held, pointer, y] = [key, e.pointerId, e.clientY];
		requestAnimationFrame(creep);
	}
	const letGo = (e: PointerEvent) => { if (e.pointerId === pointer) held = ''; };
</script>

<!-- On the window, because a row that moves in the page loses hold of the pointer. -->
<svelte:window onpointermove={(e) => { if (held && e.pointerId === pointer) { y = e.clientY; follow(); } }} onpointerup={letGo} onpointercancel={letGo} />

{#snippet icon(d: string)}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>{/snippet}

<form method="POST" action={everyone ? '?/save' : '?/arrange'} {@attach keep}>
	<input type="hidden" name="groups" value={sent} />
	<input type="hidden" name="away" value={away.join()} />
	<ol bind:this={list}>
		{#each lines as l, i (l.key)}
			<li data-key={l.key} class={{ head: !l.id, held: held === l.key, away: away.includes(l.id) }} animate:flip={{ duration: 160 }}>
				{#if l.id}
					<!-- The arrows do the same without a mouse. -->
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<span class="grip" onpointerdown={(e) => grab(e, l.key)}>
						<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 5h12M2 11h12" /></svg>
						<AppIcon app={apps.get(l.id)!} /><span class="name">{nameOf(l)}</span>
					</span>
					{#if !everyone}
						{const off = $derived(away.includes(l.id))}
						<button type="button" class="eye" aria-pressed={off} aria-label="Hide {nameOf(l)}" title={off ? 'Off. Press to show it again' : 'Turn it off, here and in your menu'} onclick={() => (away = off ? away.filter((id) => id !== l.id) : [...away, l.id])}>
							{@render icon(off ? 'M4 4l16 16M9.900 5.700A9.500 9.500 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a16 16 0 0 1-2.700 3.400M6.500 7.500A15.500 15.500 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 4.500-1.200M10 10a2.800 2.800 0 0 0 4 4' : 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0')}
						</button>
					{/if}
					<button type="button" aria-label="Move {nameOf(l)} up" disabled={i === 1} onclick={() => put(l.key, i - 1)}>{@render icon('m5 15 7-7 7 7')}</button>
					<button type="button" aria-label="Move {nameOf(l)} down" disabled={i === lines.length - 1} onclick={() => put(l.key, i + 1)}>{@render icon('m5 9 7 7 7-7')}</button>
				{:else}
					<input bind:value={l.name} aria-label="Name of this group" placeholder={headings.length > 1 ? 'Name this group' : 'Name this group, if you like'} maxlength="40" autocomplete="off" enterkeyhint="done" onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
					{#if headings.length > 1}
						<button type="button" aria-label="Remove the group {nameOf(l)}. Its apps stay" title="Remove this group. Its apps stay" onclick={() => drop(l.key)}>{@render icon('M6 6l12 12M18 6 6 18')}</button>
						<button type="button" aria-label="Move the group {nameOf(l)} up" disabled={l === headings[0]} onclick={() => swap(l.key, -1)}>{@render icon('m5 15 7-7 7 7')}</button>
						<button type="button" aria-label="Move the group {nameOf(l)} down" disabled={l === headings.at(-1)} onclick={() => swap(l.key, 1)}>{@render icon('m5 9 7 7 7-7')}</button>
					{/if}
					{#if !lines[i + 1]?.id}<p class="soft">Drag apps here</p>{/if}
				{/if}
			</li>
		{/each}
	</ol>
	<button type="button" class="btn sec" onclick={add}>{@render icon('M12 5v14M5 12h14')}Add a group</button>
	<p class="heard" aria-live="polite">{news}</p>
	<div class="bar">
		{#if said}<p class="warn" role="status">{said}</p>{/if}
		<button class="btn pri">Save</button>
		<a class="btn sec" href={everyone ? '/manage/apps' : '/apps'}>Cancel</a>
		{#if own}<button class="txt" formaction="?/reset">Use the default order</button>{/if}
	</div>
</form>

<style>
	form {
		--icon: 34px;
		min-width: 0;
		max-width: 640px;
	}
	ol {
		position: relative;
		list-style: none;
		margin: 0 0 18px;
		padding: 0;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		padding-inline: 16px 8px;
		background: var(--card);
	}
	li:not(.head) {
		border-top: 1px solid var(--line);
	}
	.head {
		padding-block: 8px;
		border-radius: 16px 16px 0 0;
	}
	/* A gap above each group, without a wrapper that dragging would have to cross. */
	.head:not(:first-child) {
		border-top: 16px solid var(--bg);
		border-radius: 16px 16px 0 0 / 32px 32px 0 0;
		background-clip: padding-box;
	}
	li:last-child,
	li:has(+ .head) {
		border-bottom-left-radius: 16px;
		border-bottom-right-radius: 16px;
	}
	.held {
		position: relative;
		z-index: 1;
		background: var(--card2);
	}
	.grip {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 58px;
		font-weight: 550;
		cursor: grab;
		touch-action: none;
		user-select: none;
		-webkit-touch-callout: none;
	}
	.grip > svg {
		flex: none;
		color: var(--soft);
	}
	.grip > :global(.face) {
		pointer-events: none;
	}
	.held .grip {
		cursor: grabbing;
	}
	.name {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.away .grip > :global(.face),
	.away .name {
		opacity: 0.45;
	}
	input:not([type='hidden']) {
		flex: 1;
		min-width: 0;
		min-height: 44px;
		margin-right: 6px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: none;
		color: var(--ink);
		font: inherit;
		font-size: 18px;
		font-weight: 650;
	}
	input::placeholder {
		color: var(--soft);
		font-weight: 500;
	}
	input:hover,
	input:focus {
		background: var(--bg);
	}
	.head p {
		flex-basis: 100%;
		padding: 4px 0 10px;
		font-size: 15px;
	}
	li button {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
	}
	li button:disabled {
		opacity: 0.25;
		cursor: default;
	}
	.eye,
	.head button {
		color: var(--soft);
	}
	.eye[aria-pressed='true'] {
		color: var(--warn);
	}
	.bar {
		position: sticky;
		z-index: 3;
		bottom: calc(76px + env(safe-area-inset-bottom));
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 12px;
		margin-top: 14px;
		padding: 12px 0;
		background: linear-gradient(transparent, var(--bg) 12px);
	}
	.bar .warn {
		flex-basis: 100%;
	}
	.heard {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	@media (max-width: 420px) {
		li {
			padding-inline: 12px 2px;
		}
		.grip {
			gap: 10px;
		}
		li button {
			width: 38px;
		}
	}
	@media (min-width: 900px) {
		.bar {
			bottom: 0;
			padding-bottom: 20px;
		}
	}
</style>
