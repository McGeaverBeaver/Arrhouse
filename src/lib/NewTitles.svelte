<script lang="ts">
	import { fromAction } from 'svelte/attachments';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import Manage from './Manage.svelte';
	import Poster from './Poster.svelte';
	import Toast from './Toast.svelte';
	import type { NewTitle, NewTitles } from './types.js';
	/** Under the Library's own matches: what else has that name, to add right there. */
	let { search, q, episodes, meant, found = $bindable(0) }: { /** The filters, as in the address. */ search: string; q: string; episodes: { id: string; name: string }[]; meant: (title: string) => string; found?: number } = $props();

	let got = $state.raw<{ q: string; parts: NewTitles[] } | null>(null);
	let failed = $state(false);
	/** Goes up once something was added. */
	let round = $state(0);
	const FEW = 5;
	let all = $state.raw<string[]>([]);
	const parts = $derived(got?.q === q ? got.parts : null);
	const count = $derived(parts?.reduce((n, p) => n + p.titles.length, 0) ?? 0);
	$effect(() => void (found = parts?.reduce((n, p) => n + p.titles.filter((t) => !t.at).length, 0) ?? 0));

	$effect(() => {
		const [asked, about] = [search, q];
		void round;
		failed = false;
		const stop = new AbortController();
		// Each look goes out to TMDB or TheTVDB, so not every letter is one.
		const timer = setTimeout(async () => {
			try {
				const answer = await fetch(`/library/new?${asked}`, { redirect: 'error', signal: stop.signal });
				if (!answer.ok) throw new Error();
				const next = (await answer.json()) as NewTitles[];
				if (stop.signal.aborted) return;
				if (got?.q !== about) all = [];
				got = { q: about, parts: next };
			} catch {
				if (!stop.signal.aborted) failed = true;
			}
		}, 400);
		return () => {
			clearTimeout(timer);
			stop.abort();
		};
	});

	const WORDS = { movie: { one: 'movie', many: 'movies', other: 'Movies' }, tv: { one: 'show', many: 'shows', other: 'TV shows' } };

	let chosen = $state.raw<{ t: NewTitle; of: NewTitles } | null>(null);
	let dialog = $state<HTMLDialogElement>();
	let warn = $state('');
	let busy = $state(false);
	let said = $state.raw<{ ok: boolean; message: string } | null>(null);
	function choose(t: NewTitle, of: NewTitles) {
		chosen = { t, of };
		warn = '';
		dialog?.showModal();
	}
	const adding = (_: Parameters<SubmitFunction>[0]) => {
		busy = true;
		return async ({ result }: Parameters<Exclude<Awaited<ReturnType<SubmitFunction>>, void>>[0]) => {
			busy = false;
			const answer = (result.type === 'success' || result.type === 'failure' ? result.data : undefined) as { ok: boolean; message: string } | undefined;
			if (!answer?.ok) return void (warn = answer?.message ?? 'The site didn’t answer. Try again in a moment.');
			dialog?.close();
			said = answer;
			await refreshAll();
			round++;
		};
	};
</script>

<section id="more" aria-label="More with this name">
	{#if failed}<p class="soft" role="status">The site didn’t answer. Try again in a moment.</p>
	{:else if !parts}<p class="soft" role="status">Looking for more…</p>
	{:else}
		{#each parts as p, i (p.kind)}
			{#if p.problem}<p class="warn" role="alert">{p.problem}</p>
			{:else if p.titles.length}
				<h2>{i ? WORDS[p.kind].other : `More ${WORDS[p.kind].many}`}</h2>
				<ul>
					{#each all.includes(p.kind) ? p.titles : p.titles.slice(0, FEW) as t (t.id)}
						<li>
							<div class="pic"><Poster src={t.poster} title={t.title} /></div>
							<div class="info">
								<h3>{t.title} <span class="soft">{t.year}</span></h3>
								<p class="soft">{t.summary}</p>
							</div>
							<div class="act">
								{#if t.at}<span class="good">In the library</span><Manage at={t.at} title={t.title} />
								{:else}<button class="btn pri" aria-label="Add {t.title}{t.year && `, ${t.year}`}" aria-haspopup="dialog" onclick={() => choose(t, p)}>Add</button>{/if}
							</div>
						</li>
					{/each}
				</ul>
				{#if p.titles.length > FEW && !all.includes(p.kind)}<button class="btn sec all" onclick={() => (all = [...all, p.kind])}>Show all {p.titles.length} {WORDS[p.kind].many}</button>{/if}
			{:else if !i && p.meant.length}
				<p class="meant">Did you mean {#each p.meant as m (m)}<a class="btn sec" href={meant(m)}>{m}</a>{/each}</p>
			{/if}
		{/each}
		{#if !count && !parts.some((p) => p.problem || p.meant.length)}<p class="soft" role="status">Nothing else has that name.</p>{/if}
	{/if}
</section>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby="add" onclick={(e) => e.target === dialog && dialog?.close()}>
	{#if chosen}
		<form
			class="choose"
			method="POST"
			action="/library?/add"
			{@attach fromAction(enhance, () => adding)}
		>
			<h2 id="add">Add {chosen.t.title}{chosen.t.year && ` (${chosen.t.year})`}</h2>
			<input type="hidden" name="kind" value={chosen.of.kind} />
			<input type="hidden" name="id" value={chosen.t.id} />
			<label class="field">Quality<select name="profile">{#each chosen.of.profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}</select></label>
			{#if chosen.of.kind === 'tv'}<label class="field">Episodes<select name="episodes">{#each episodes as e (e.id)}<option value={e.id}>{e.name}</option>{/each}</select></label>{/if}
			{#if chosen.of.folders.length > 1}
				<label class="field">Folder<select name="folder">{#each chosen.of.folders as x (x.path)}<option value={x.path}>{x.path}{x.free && ` (${x.free})`}</option>{/each}</select></label>
			{:else}<input type="hidden" name="folder" value={chosen.of.folders[0]?.path ?? ''} />{/if}
			<label class="switch"><span>Search right away<small>Otherwise {chosen.of.app} waits until a new copy comes by.</small></span><input type="checkbox" name="search" checked /></label>
			{#if warn}<p class="warn" role="alert">{warn}</p>{/if}
			<div class="acts">
				<button class="btn pri" disabled={busy}>Add this {WORDS[chosen.of.kind].one}</button>
				<button type="button" class="btn sec" onclick={() => dialog?.close()}>Cancel</button>
			</div>
		</form>
	{/if}
</dialog>
<Toast form={said} />

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		max-width: 1000px;
		padding-top: 14px;
		scroll-margin-top: 90px;
	}
	section h2:not(:first-child) {
		margin-top: 22px;
	}
	.all {
		justify-self: start;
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
	h3 {
		font-size: 18px;
		line-height: 1.25;
		letter-spacing: 0;
		overflow-wrap: anywhere;
	}
	h3 .soft {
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
