<script lang="ts">
	import { page } from '$app/state';
	import type { Place, SeriesList } from './types.ts';
	import Ask from './Ask.svelte';
	import Poster from './Poster.svelte';
	import StatusLine from './StatusLine.svelte';
	/** Asks for the movies of a series that aren't here yet. Somebody sees which ones, and how many requests that takes, before anything is asked. */
	let { of, kind = 'sec', big = false, words = false }: { of: Pick<Place, 'id' | 'name'>; kind?: 'pri' | 'sec'; big?: boolean; /** As a link, where buttons have no room. */ words?: boolean } = $props();
	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let list = $state.raw<SeriesList | null>(null);
	let picked = $state.raw<string[]>([]);
	let busy = $state(false);
	let problem = $state('');
	const open = $derived(list?.movies.filter((m) => m.canRequest) ?? []);
	const most = $derived(list?.left ? list.left.left : Infinity);
	const over = $derived(picked.length > most);
	const movies = (n: number) => `${n} ${n === 1 ? 'movie' : 'movies'}`;
	async function look() {
		if (busy) return;
		busy = true;
		problem = '';
		list = await fetch(`/series/${of.id}/list`, { redirect: 'error' }).then((r) => (r.ok ? (r.json() as Promise<SeriesList>) : null), () => null);
		busy = false;
		if (!list) problem = 'We can’t look that up right now. Please try again.';
		// What isn't out yet can be asked for too, but nobody has to think of that first.
		picked = open.filter((m) => !m.soon).slice(0, most === Infinity ? undefined : most).map((m) => m.key);
		dialog?.showModal();
	}
	// The answer shows at the bottom of the page, and the list is out of date by then.
	$effect(() => {
		if (page.form?.slug === `series-${of.id}`) dialog?.close();
	});
	const note = $derived.by(() => {
		if (!list || !open.length) return '';
		const { left, sure } = list;
		if (left) return over ? `You have ${movies(left.left)} left${left.next ? `. More from ${left.next}` : ''}.` : `Uses ${picked.length} of the ${movies(left.left)} you have left.`;
		if (sure && picked.length > sure.left) return `${sure.left ? `${movies(sure.left)} can be approved right away` : 'These wait for approval'}${sure.left ? ', the others wait for approval' : ''}.`;
		return '';
	});
</script>

<button type="button" class={words ? 'txt' : ['btn', kind, big && 'big']} aria-busy={busy} aria-haspopup="dialog" aria-label="Request the full {of.name}" onclick={look}>{busy ? 'One moment…' : 'Request full series'}</button>
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby={id} onclick={(e) => e.target === dialog && dialog?.close()}>
	<div class="all">
		<header>
			<h2 {id}>{of.name}</h2>
			<button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
		</header>
		{#if problem}<p class="warn" role="alert">{problem}</p>
		{:else if list}
			<Ask title="series-{of.id}" name={of.name} label={picked.length ? `Request ${movies(picked.length)}` : 'Request'} disabled={!picked.length || over}>
				<ul>
					{#each list.movies as m (m.key)}
						<li>
							{#snippet about()}
								<span class="pic"><Poster src={m.poster} title="" /></span>
								<span class="what"><strong>{m.title}</strong><span class="soft">{m.year || 'No date yet'}</span>{#if !m.canRequest || m.soon}<StatusLine status={m.status} />{/if}</span>
							{/snippet}
							{#if m.canRequest}<label><input type="checkbox" name="movie" value={m.key} checked={picked.includes(m.key)} onchange={(e) => (picked = open.map((o) => o.key).filter((k) => (k === m.key ? e.currentTarget.checked : picked.includes(k))))} />{@render about()}</label>
							{:else}<div class="has"><i></i>{@render about()}</div>{/if}
						</li>
					{/each}
				</ul>
				{#if !open.length}<p class="soft">Everything is here or on its way.</p>{:else if note}<p class={over ? 'warn' : 'soft'}>{note}</p>{/if}
			</Ask>
		{/if}
	</div>
</dialog>

<style>
	.all {
		padding: 22px 24px calc(24px + env(safe-area-inset-bottom));
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
		margin-bottom: 8px;
	}
	h2 {
		font-size: 26px;
		overflow-wrap: anywhere;
	}
	.close {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: rgb(255 255 255 / 0.08);
	}
	ul {
		list-style: none;
		margin: 0 0 14px;
		padding: 0;
		max-height: max(200px, 100dvh - 320px);
		overflow-y: auto;
		scrollbar-width: thin;
	}
	li + li {
		border-top: 1px solid var(--line);
	}
	label,
	.has {
		display: grid;
		grid-template-columns: 24px 46px minmax(0, 1fr);
		align-items: center;
		gap: 14px;
		padding: 10px 4px;
	}
	label {
		cursor: pointer;
	}
	.what {
		display: grid;
		gap: 2px;
		font-size: 15px;
	}
	strong {
		font-size: 17px;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	input {
		width: 24px;
		height: 24px;
		margin: 0;
		accent-color: var(--acc);
	}
	p {
		margin-bottom: 14px;
	}
	.all :global(form > .btn) {
		width: 100%;
	}
</style>
