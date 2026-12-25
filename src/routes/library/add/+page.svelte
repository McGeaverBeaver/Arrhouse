<script lang="ts">
	import { goto } from '$app/navigation';
	import { navigating } from '$app/state';
	import { keep } from '#lib/keep.ts';
	import Manage from '#lib/Manage.svelte';
	import Poster from '#lib/Poster.svelte';
	import Toast from '#lib/Toast.svelte';
	import type { NewTitle } from '#lib/types.ts';
	let { data, form } = $props();
	const word = $derived(data.kind === 'movie' ? 'movie' : 'show');
	let text = $derived(data.q);
	const at = (q: string, kind = data.kind) => `/library/add?${new URLSearchParams({ kind, ...(q && { q }) })}`;
	let timer: ReturnType<typeof setTimeout>;
	function look() {
		clearTimeout(timer);
		if (text.trim() !== data.q) void goto(at(text.trim()), { replace: true, reset: false });
	}
	const typed = () => {
		clearTimeout(timer);
		// Each look goes out to TMDB or TheTVDB, so not every letter is one.
		timer = setTimeout(look, 600);
	};
	const looking = $derived(navigating.to?.url.pathname === '/library/add');

	let chosen = $state<NewTitle | null>(null);
	let dialog = $state<HTMLDialogElement>();
	function choose(t: NewTitle) {
		chosen = t;
		dialog?.showModal();
	}
	$effect(() => {
		// The popup goes away once it worked.
		if (form?.ok) dialog?.close();
	});
</script>

<svelte:head><title>Add a {word} – {data.site.name}</title></svelte:head>

<main class="pad">
	<a class="txt back" href="/library?kind={data.kind}">Library</a>
	<div class="head">
		<h1>Add a {word}</h1>
		{#if data.on.movie && data.on.tv}
			<nav aria-label="Movies or shows">
				<a href={at(data.q, 'movie')} aria-current={data.kind === 'movie' ? 'page' : undefined}>Movies</a>
				<a href={at(data.q, 'tv')} aria-current={data.kind === 'tv' ? 'page' : undefined}>TV shows</a>
			</nav>
		{/if}
	</div>
	{#if !data.on[data.kind]}
		<p class="panel">{data.app} isn’t connected.</p>
	{:else}
		<form role="search" action="/library/add" onsubmit={(e) => { e.preventDefault(); look(); }}>
			<input type="hidden" name="kind" value={data.kind} />
			<!-- svelte-ignore a11y_autofocus -->
			<input class="box" name="q" type="search" bind:value={text} oninput={typed} placeholder="Name of the {word}" aria-label="Name of the {word}" autocomplete="off" enterkeyhint="search" autofocus />
		</form>
		{#if data.problem}<p class="warn" role="alert">{data.problem}</p>
		{:else if looking}<p class="soft" role="status">Looking…</p>
		{:else if data.q.length > 1 && !data.titles.length}
			<p role="status">Nothing was found for “{data.q}”.</p>
			{#if data.meant.length}<p class="meant">Did you mean {#each data.meant as m (m)}<a class="btn sec" href={at(m)}>{m}</a>{/each}</p>{/if}
		{/if}
		<ul class={{ old: looking }}>
			{#each data.titles as t (t.id)}
				<li>
					<div class="pic"><Poster src={t.poster} title={t.title} /></div>
					<div class="info">
						<h2>{t.title} <span class="soft">{t.year}</span></h2>
						<p class="soft">{t.summary}</p>
					</div>
					<div class="act">
						{#if t.at}<span class="good">In the library</span><Manage at={t.at} title={t.title} />
						{:else}<button class="btn pri" aria-label="Add {t.title}{t.year && `, ${t.year}`}" aria-haspopup="dialog" onclick={() => choose(t)}>Add</button>{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</main>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby="add" onclick={(e) => e.target === dialog && dialog?.close()}>
	{#if chosen}
		<form class="choose" method="POST" action="?/add&{new URLSearchParams({ kind: data.kind, q: data.q })}" {@attach keep}>
			<h2 id="add">Add {chosen.title}{chosen.year && ` (${chosen.year})`}</h2>
			<input type="hidden" name="kind" value={data.kind} />
			<input type="hidden" name="id" value={chosen.id} />
			<label class="field">Quality<select name="profile">{#each data.choices.profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}</select></label>
			{#if data.kind === 'tv'}<label class="field">Episodes<select name="episodes">{#each data.episodes as e (e.id)}<option value={e.id}>{e.name}</option>{/each}</select></label>{/if}
			{#if data.choices.folders.length > 1}
				<label class="field">Folder<select name="folder">{#each data.choices.folders as x (x.path)}<option value={x.path}>{x.path}{x.free && ` (${x.free})`}</option>{/each}</select></label>
			{:else}<input type="hidden" name="folder" value={data.choices.folders[0]?.path ?? ''} />{/if}
			<label class="switch"><span>Search right away<small>Otherwise {data.app} waits until a new copy comes by.</small></span><input type="checkbox" name="search" checked /></label>
			{#if form && !form.ok}<p class="warn" role="alert">{form.message}</p>{/if}
			<div class="acts">
				<button class="btn pri">Add this {word}</button>
				<button type="button" class="btn sec" onclick={() => dialog?.close()}>Cancel</button>
			</div>
		</form>
	{/if}
</dialog>
<Toast form={form?.ok ? form : null} />

<style>
	main {
		padding-top: 14px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 16px;
	}
	main > :global(*) {
		max-width: 1000px;
	}
	.back {
		justify-self: start;
		margin-bottom: -14px;
	}
	.head,
	nav {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 28px;
	}
	nav {
		gap: 22px;
	}
	nav a {
		min-height: 44px;
		display: flex;
		align-items: center;
		font-weight: 600;
		color: var(--soft);
		border-bottom: 2px solid transparent;
	}
	nav [aria-current] {
		color: var(--ink);
		border-color: var(--acc);
	}
	.box {
		width: 100%;
		min-height: 52px;
		padding: 0 16px;
		border: 1px solid var(--line);
		border-radius: 10px;
		background: var(--card);
		font-size: 18px;
	}
	.box::placeholder {
		color: #929296;
		opacity: 1;
	}
	.meant {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.old {
		opacity: 0.5;
	}
	li {
		display: grid;
		grid-template-columns: 76px minmax(0, 1fr);
		gap: 10px 16px;
		padding: 16px 0;
		border-top: 1px solid var(--line);
	}
	.pic {
		grid-row: 1 / 3;
	}
	h2 {
		font-size: 18px;
		line-height: 1.25;
		letter-spacing: 0;
		overflow-wrap: anywhere;
	}
	h2 .soft {
		font-weight: 500;
	}
	.info p {
		margin-top: 4px;
		font-size: 15px;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
	}
	.act {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
	}
	.choose {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 18px;
		padding: 24px 20px calc(24px + env(safe-area-inset-bottom));
	}
	.choose h2 {
		font-size: 24px;
	}
	@media (min-width: 700px) {
		li {
			grid-template-columns: 76px minmax(0, 1fr) auto;
			align-items: center;
		}
		.pic {
			grid-row: auto;
		}
		.act {
			justify-content: flex-end;
		}
		.choose {
			padding: 28px 32px 32px;
		}
	}
</style>
