<script lang="ts">
	import { fromAction } from 'svelte/attachments';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import Manage from './Manage.svelte';
	import Poster from './Poster.svelte';
	import type { Folders, NewTitle, NewTitles } from './types.js';
	type Kind = 'movie' | 'tv';
	/** Under the Library's own matches: what else has that name, to add right there. */
	let { kind, on, search, q, typing, episodes, meant, onadded, found = $bindable(0) }: {
		kind: Kind; on: Record<Kind, boolean>; /** The filters, as in the address. */ search: string; q: string; /** What is in the box isn't what the page shows yet. */ typing: boolean; episodes: { id: string; name: string }[]; meant: (title: string) => string;
		/** The page says it, because this can move or go away once the title is there. */ onadded: (said: { ok: boolean; message: string }) => void; found?: number;
	} = $props();

	const WORDS = { movie: { one: 'movie', many: 'movies', other: 'Movies' }, tv: { one: 'show', many: 'shows', other: 'TV shows' } };
	const kinds = $derived((kind === 'movie' ? (['movie', 'tv'] as const) : (['tv', 'movie'] as const)).filter((k) => on[k]));
	const LATE: NewTitles = { app: '', titles: [], meant: [], problem: 'The site didn’t answer. Try again in a moment.', profiles: [] };
	/** Each on its own, so one that is slow doesn't hold up the other. */
	const got = $state<Record<Kind, { q: string; part: NewTitles } | null>>({ movie: null, tv: null });
	/** Goes up once something was added. */
	const round = $state({ movie: 0, tv: 0 });
	const FEW = 5;
	let all = $state.raw<string[]>([]);
	const parts = $derived(kinds.map((k) => ({ kind: k, part: got[k]?.q === q ? got[k].part : null })));
	const waiting = $derived(parts.filter((p) => !p.part).length);
	$effect(() => void (found = parts.reduce((n, p) => n + (p.part?.titles.filter((t) => !t.at).length ?? 0), 0)));

	for (const k of ['movie', 'tv'] as const) {
		// The page looks again by itself every half a minute. Only another question may ask again.
		const asked = $derived(!on[k] ? '' : k === kind ? search : `other&${new URLSearchParams({ kind: k, q })}`);
		const about = $derived(q);
		const wait = $derived(typing);
		$effect(() => {
			const [question, name] = [asked, about];
			void round[k];
			if (!question || wait) return;
			const stop = new AbortController();
			// Each look goes out to TMDB or TheTVDB, so it waits until someone is done typing.
			const timer = setTimeout(async () => {
				const part = await fetch(`/library/new?${question}`, { redirect: 'error', signal: stop.signal }).then((r) => (r.ok ? (r.json() as Promise<NewTitles>) : LATE)).catch(() => LATE);
				if (stop.signal.aborted) return;
				if (got[k]?.q !== name) all = all.filter((x) => x !== k);
				got[k] = { q: name, part };
			}, 700);
			return () => {
				clearTimeout(timer);
				stop.abort();
			};
		});
	}

	let chosen = $state.raw<{ t: NewTitle; kind: Kind; of: NewTitles } | null>(null);
	let folders = $state.raw<Folders['folders'] | null>(null);
	let dialog = $state<HTMLDialogElement>();
	let warn = $state('');
	let busy = $state(false);
	async function choose(t: NewTitle, k: Kind, of: NewTitles) {
		const mine = (chosen = { t, kind: k, of });
		warn = '';
		folders = null;
		dialog?.showModal();
		const answer: Folders = await fetch(`/library/new?folders&kind=${k}`, { redirect: 'error' }).then((r) => (r.ok ? r.json() : { folders: [], problem: LATE.problem })).catch(() => ({ folders: [], problem: LATE.problem }));
		if (chosen !== mine) return;
		if (answer.problem) warn = answer.problem;
		else if (!answer.folders.length) warn = `Add a folder in ${of.app} first.`;
		else folders = answer.folders;
	}
	const adding = (_: Parameters<SubmitFunction>[0]) => {
		const mine = chosen;
		busy = true;
		return async ({ result }: Parameters<Exclude<Awaited<ReturnType<SubmitFunction>>, void>>[0]) => {
			busy = false;
			const answer = (result.type === 'success' || result.type === 'failure' ? result.data : undefined) as { ok: boolean; message: string } | undefined;
			if (answer?.ok) {
				// By now another title can be open in the popup.
				if (chosen === mine) dialog?.close();
				onadded(answer);
				await refreshAll();
				if (mine) round[mine.kind]++;
			} else if (chosen === mine && dialog?.open) warn = answer?.message ?? LATE.problem;
			else onadded({ ok: false, message: answer?.message ?? LATE.problem });
		};
	};
</script>

<section id="more" aria-label="More with this name">
	{#if waiting === parts.length}<p class="soft" role="status">Looking for more…</p>
	{:else}
		{#each parts as { kind: k, part: p }, i (k)}
			{#if !p}<p class="soft" role="status">Looking for {WORDS[k].many}…</p>
			{:else if p.problem}<p class="warn" role="alert">{p.problem}</p>
			{:else if p.titles.length}
				<h2>{i ? WORDS[k].other : `More ${WORDS[k].many}`}</h2>
				<ul>
					{#each all.includes(k) ? p.titles : p.titles.slice(0, FEW) as t (t.id)}
						<li>
							<div class="pic"><Poster src={t.poster} title={t.title} /></div>
							<div class="info">
								<h3>{t.title} <span class="soft">{t.year}</span></h3>
								<p class="soft">{t.summary}</p>
							</div>
							<div class="act">
								{#if t.at}<span class="good">In the library</span><Manage at={t.at} title={t.title} cover={t.poster} />
								{:else}<button class="btn pri" aria-label="Add {t.title}{t.year && `, ${t.year}`}" aria-haspopup="dialog" onclick={() => choose(t, k, p)}>Add</button>{/if}
							</div>
						</li>
					{/each}
				</ul>
				{#if p.titles.length > FEW && !all.includes(k)}<button class="btn sec all" onclick={() => (all = [...all, k])}>Show all {p.titles.length} {WORDS[k].many}</button>{/if}
			{:else if !i && p.meant.length}
				<p class="meant">Did you mean {#each p.meant as m (m)}<a class="btn sec" href={meant(m)}>{m}</a>{/each}</p>
			{/if}
		{/each}
		{#if !waiting && !parts.some(({ part: p }, i) => p && (p.titles.length || p.problem || (!i && p.meant.length)))}<p class="soft" role="status">Nothing else has that name.</p>{/if}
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
			<input type="hidden" name="kind" value={chosen.kind} />
			<input type="hidden" name="id" value={chosen.t.id} />
			<label class="field">Quality<select name="profile">{#each chosen.of.profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}</select></label>
			{#if chosen.kind === 'tv'}<label class="field">Episodes<select name="episodes">{#each episodes as e (e.id)}<option value={e.id}>{e.name}</option>{/each}</select></label>{/if}
			{#if folders && folders.length > 1}
				<label class="field">Folder<select name="folder">{#each folders as x (x.path)}<option value={x.path}>{x.path}{x.free && ` (${x.free})`}</option>{/each}</select></label>
			{:else}<input type="hidden" name="folder" value={folders?.[0]?.path ?? ''} />{/if}
			<label class="switch"><span>Search right away<small>Otherwise {chosen.of.app} waits until a new copy comes by.</small></span><input type="checkbox" name="search" checked /></label>
			{#if warn}<p class="warn" role="alert">{warn}</p>{/if}
			<div class="acts">
				<button class="btn pri" disabled={busy || !folders?.length}>Add this {WORDS[chosen.kind].one}</button>
				<button type="button" class="btn sec" onclick={() => dialog?.close()}>Cancel</button>
			</div>
		</form>
	{/if}
</dialog>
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
