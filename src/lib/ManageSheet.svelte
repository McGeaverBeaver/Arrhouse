<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { words, type Managing, type View } from './managing.svelte.ts';
	import type { Choices, Part, Past, Release, Rename, Sharing, Strays } from './types.js';
	import Releases from './Releases.svelte';
	import TitleLink from './TitleLink.svelte';
	import Toast from './Toast.svelte';
	/** The popup of a title that is managed: one thing at a time. `home` is what it starts with and goes back to. */
	let { m, view = $bindable(), home, href = '', cover = '', onclose }: { /** Its poster, when there is one. */ cover?: string; m: Managing; view: View | null; home?: Snippet; /** The title's own page. */ href?: string; onclose: () => void } = $props();

	type Found = { list: string; total: number; releases: Release[] };
	let found = $state.raw<Found | null>(null);
	let names = $state.raw<Rename[] | null>(null);
	let past = $state.raw<Past[] | null>(null);
	let strays = $state.raw<Strays | null>(null);
	let choices = $state.raw<Choices | null>(null);
	let problem = $state('');
	let keepFiles = $state<boolean | null>(null);
	let dialog = $state<HTMLDialogElement>();
	let heading = $state<HTMLElement>();
	const title = $derived(m.title);
	const busy = $derived(m.busy);

	// What is filled in here.
	let quality = $state(0);
	let languages = $state<number[]>([]);
	let folder = $state('');
	let move = $state(true);
	let tags = $state<number[]>([]);
	let tag = $state('');
	/** For each file the episode it is, as its numbers with a comma. Empty is not to be added. */
	let chosen = $state<Record<number, string>>({});
	let seasonOf = $state<Record<number, number>>({});

	let looking: AbortController | null = null;
	/** Looks up what this needs to show. An answer that comes too late is thrown away. */
	async function look<T>(query: Record<string, string | number | undefined>, got: (answer: T) => void) {
		const mine = (looking = new AbortController());
		problem = '';
		try {
			const answer = await m.call<T>(query, mine.signal);
			if (looking === mine) got(answer);
		} catch (e) {
			if (looking === mine) problem = words(e);
		}
	}
	const search = (part: Part) => ((found = null), look<Found>({ get: 'releases', ...part }, (a) => (found = a)));
	const choose = () => look<Choices>({ get: 'choices' }, (a) => (choices = a));
	function start(v: View | null) {
		looking?.abort();
		looking = null;
		found = names = past = strays = keepFiles = null;
		problem = '';
		dialog?.scrollTo(0, 0);
		if (!v) return;
		heading?.focus();
		if (v.name === 'pick') void search(v.part);
		if (v.name === 'names') void look<{ renames: Rename[] }>({ get: 'renames', season: v.season }, (a) => (names = a.renames));
		if (v.name === 'past') void look<{ past: Past[] }>({ get: 'past', ...v.part }, (a) => (past = a.past));
		if (v.name === 'add')
			void look<Strays>({ get: 'strays' }, (a) => {
				strays = a;
				const movie = title?.kind === 'movie';
				chosen = Object.fromEntries(a.files.map((f) => [f.n, movie ? (a.files.length === 1 ? 'movie' : '') : f.episodes.join()]));
				seasonOf = Object.fromEntries(a.files.map((f) => [f.n, a.episodes.find((e) => e.id === f.episodes[0])?.season ?? a.episodes.at(-1)?.season ?? 1]));
			});
		if (v.name === 'details') [quality, languages] = [v.quality, v.languages.filter((l) => l > 0)];
		if (v.name === 'folder') [folder, move] = ['', true];
		if (v.name === 'tags') [tags, tag] = [[...(title?.tags ?? [])], ''];
		if (v.name === 'details' || v.name === 'folder' || v.name === 'tags') void choose();
	}
	let last: View | null = null;
	$effect(() => {
		if (view === last) return;
		last = view;
		start(view);
	});

	/** Back to the start, or away when there is none. */
	const done = () => (home ? (view = null) : dialog?.close());
	const doing = async (id: string, body: Parameters<Managing['act']>[1]) => void ((await m.act(id, body)) && done());
	const get = (r: Release) => found && doing(`get-${r.n}`, { do: 'get', list: found.list, n: r.n });
	async function remove() {
		if (!title || keepFiles === null) return;
		const message = await m.act('remove', { do: 'remove', id: title.id, files: !keepFiles });
		if (!message) return;
		m.said = null;
		view = { name: 'gone', message };
	}
	const adding = $derived(strays?.files.filter((f) => chosen[f.n]) ?? []);
	const add = () =>
		strays && doing('add', { do: 'add', list: strays.list, files: adding.map((f) => ({ n: f.n, episodes: title?.kind === 'movie' ? [] : chosen[f.n].split(',').map(Number) })) });
	const seasons = $derived([...new Set(strays?.episodes.map((e) => e.season))]);

	const head = $derived.by(() => {
		switch (view?.name) {
			case undefined: case 'gone': return title?.title ?? 'Quick manage';
			case 'pick': return 'Pick a download';
			case 'files': case 'many': return 'Delete files';
			case 'fix': return 'Fix a bad copy';
			case 'names': return 'Rename files';
			case 'past': return 'History';
			case 'leave': return 'Remove later';
			case 'details': return 'Quality and language';
			case 'folder': return 'Change folder';
			case 'tags': return 'Tags';
			case 'add': return 'Add files';
			case 'remove': return `Remove ${title?.title}`;
		}
	});
	onMount(() => {
		dialog?.showModal();
		return () => looking?.abort();
	});
</script>

{#snippet others(list: Sharing[] = [])}
	{#if list.length}<p class="warn">The same {list.length === 1 ? 'file also holds' : 'files also hold'} {list.length > 6 ? `${list.length} other episodes` : list.map((e) => e.name).join(' and ')}. {list.length === 1 ? 'It loses its file' : 'They lose their files'} too.</p>{/if}
{/snippet}
{#snippet wait(says = 'One moment…')}
	{#if problem}<p class="warn" role="alert">{problem}</p>{:else}<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>{says}</p>{/if}
{/snippet}

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class={['sheet', view?.name === 'pick' && 'wide', found && found.releases.length > 8 && 'long']} bind:this={dialog} aria-labelledby="manage" {onclose} onclick={(e) => e.target === dialog && dialog?.close()}>
	<div class="all">
		<div class="top">
			{#if home && view && view.name !== 'gone'}
				<button class="round" aria-label="Back" onclick={() => (view = null)}>
					<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
				</button>
			{/if}
			{#if cover && !view}<img src={cover} alt="" width="74" height="111" />{/if}
			<h2 id="manage" class={{ big: !view }} bind:this={heading} tabindex="-1">{#if href && title && !view}<TitleLink {href} title={head} />{:else}{head}{/if}</h2>
			<button class="round" aria-label="Close" onclick={() => dialog?.close()}>
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
			</button>
		</div>
		{#if home && title && view && !['gone', 'pick', 'past', 'fix', 'files', 'details'].includes(view.name) && !head.includes(title.title)}<p class="of">{title.title}</p>{/if}

		{#if !view}{@render home?.()}
		{:else if view.name === 'gone'}
			<p role="status">{view.message}</p>
			<button class="btn pri" onclick={() => dialog?.close()}>Done</button>
		{:else if view.name === 'pick'}
			<p class="soft">For {view.of}</p>
			{#if problem}
				<p class="warn" role="alert">{problem}</p>
				<button class="btn sec" onclick={() => view?.name === 'pick' && search(view.part)}>Search again</button>
			{:else if !found}
				<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>Asking every place {title?.app} searches. This can take a minute.</p>
			{:else}
				{#if found.releases.length}<Releases releases={found.releases} total={found.total} app={title?.app ?? 'It'} {busy} onget={get} />
				{:else}<p>Nothing was found. It may not be out yet, or the places {title?.app} searches don’t have it.</p>{/if}
			{/if}
		{:else if view.name === 'names'}
			{const season = $derived(view.season)}
			{#if problem}<p class="warn" role="alert">{problem}</p>
			{:else if !names}<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>One moment…</p>
			{:else if !names.length}<p>Every file already has the name that is set in {title?.app}.</p>
			{:else}
				<p>{names.length === 1 ? 'This file gets a new name' : `These ${names.length} files get new names`}. Nothing is deleted.</p>
				<ul class="lines">{#each names as n (n.from)}<li><small>{n.from}</small><span>{n.to}</span></li>{/each}</ul>
				<div class="acts">
					<button class="btn pri" disabled={busy !== ''} onclick={() => doing('rename', { do: 'rename', season })}>{busy === 'rename' ? 'One moment…' : names.length === 1 ? 'Rename the file' : `Rename ${names.length} files`}</button>
					<button class="btn sec" onclick={done}>Cancel</button>
				</div>
			{/if}
		{:else if view.name === 'past'}
			<p class="soft">{view.of}</p>
			{#if problem}<p class="warn" role="alert">{problem}</p>
			{:else if !past}<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>One moment…</p>
			{:else if !past.length}<p>Nothing has happened yet.</p>
			{:else}<ul class="lines">{#each past as p, i (i)}<li><span>{p.what}</span><small>{p.when}{p.name && ` · ${p.name}`}</small></li>{/each}</ul>{/if}
		{:else if view.name === 'fix'}
			{const { part, of, also } = $derived(view)}
			<p>For a copy of <strong>{of}</strong> that won’t play, has the wrong sound or language, or is the wrong title.</p>
			<p>The file is deleted, {title?.app} never uses that same download again, and it looks for another one. Until that arrives, nobody can watch it.</p>
			{@render others(also)}
			<div class="acts">
				<button class="btn danger" disabled={busy !== ''} onclick={() => doing('fix', { do: 'fix', ...part, also: also?.map((e) => e.id) })}>{busy === 'fix' ? 'One moment…' : 'Delete it and find another'}</button>
				<button class="btn sec" onclick={done}>Keep it</button>
			</div>
		{:else if view.name === 'files'}
			{const { part, of, what, also } = $derived(view)}
			<p>This deletes {what} of <strong>{of}</strong> from the server. It stays in {title?.app}, so if it is monitored it can be downloaded again.</p>
			{@render others(also)}
			<div class="acts">
				<button class="btn danger" disabled={busy !== ''} onclick={() => doing('files', { do: 'files', ...part, also: also?.map((e) => e.id) })}>{busy === 'files' ? 'Deleting…' : `Yes, delete ${what}`}</button>
				<button class="btn sec" onclick={done}>Keep {what.startsWith('the file') ? 'it' : 'them'}</button>
			</div>
		{:else if view.name === 'many'}
			{const { episodes, files, also } = $derived(view)}
			<p>This deletes the files of {files} {files === 1 ? 'episode' : 'episodes'} of <strong>{title?.title}</strong> from the server. What is monitored can be downloaded again.</p>
			{@render others(also)}
			<div class="acts">
				<button class="btn danger" disabled={busy !== ''} onclick={() => doing('files', { do: 'many', episodes, what: 'files', also: also.map((e) => e.id) })}>{busy === 'files' ? 'Deleting…' : 'Yes, delete them'}</button>
				<button class="btn sec" onclick={done}>Keep them</button>
			</div>
		{:else if view.name === 'leave' && title}
			{const days = $derived(view.days)}
			<p>{title.title} goes on PrunerrXT’s list. Everyone can watch it until then, and you can take it off the list at any time. After that PrunerrXT deletes it the way it is set up there{title.files && title.size ? `, which can free ${title.size}` : ''}.</p>
			<div class="acts">
				<button class="btn danger" disabled={busy !== ''} onclick={() => doing('leave', { do: 'leave', days })}>{busy === 'leave' ? 'One moment…' : `Remove it in ${days} days`}</button>
				<button class="btn sec" onclick={done}>Keep it</button>
			</div>
		{:else if view.name === 'details'}
			{const id = $derived(view.id)}
			<p class="soft">{view.of}</p>
			{#if !choices}{@render wait()}
			{:else}
				<label class="field">Quality
					<select bind:value={quality}>{#if !choices.qualities.some((q) => q.id === quality)}<option value={quality}>Unknown</option>{/if}{#each choices.qualities as q (q.id)}<option value={q.id}>{q.name}</option>{/each}</select>
				</label>
				<div class="field">Language
					{#if languages.length}<div class="chips">{#each languages as l (l)}{const name = $derived(choices.languages.find((x) => x.id === l)?.name ?? 'Unknown')}<button class="chip" aria-label="Remove {name}" onclick={() => (languages = languages.filter((x) => x !== l))}>{name}<span aria-hidden="true">×</span></button>{/each}</div>{/if}
					<select aria-label="Add a language" value="" onchange={(e) => { const l = Number(e.currentTarget.value); if (l) languages = [...languages, l]; e.currentTarget.value = ''; }}>
						<option value="">Add a language</option>{#each choices.languages.filter((l) => !languages.includes(l.id)) as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
					</select>
				</div>
				<p class="soft">This corrects what {title?.app} thinks the file is. The file stays the same.</p>
				<button class="btn pri" disabled={busy !== '' || !languages.length || !quality} onclick={() => doing('details', { do: 'details', file: id, quality, languages })}>{busy === 'details' ? 'Saving…' : 'Save'}</button>
			{/if}
		{:else if view.name === 'folder'}
			<p class="soft">{title?.folder}</p>
			{#if !choices}{@render wait()}
			{:else}
				<label class="field">New place
					<select bind:value={folder}><option value="">Choose a folder</option>{#each choices.folders as f (f.path)}<option value={f.path}>{f.path}{f.free && ` · ${f.free}`}</option>{/each}</select>
				</label>
				<label class="switch full"><span>Move the files too{#if !move}<small>Without it, the files have to be there already.</small>{/if}</span><input type="checkbox" bind:checked={move} /></label>
				<button class="btn pri" disabled={busy !== '' || !folder} onclick={() => doing('folder', { do: 'folder', to: folder, move })}>{busy === 'folder' ? 'One moment…' : move ? 'Move' : 'Change folder'}</button>
			{/if}
		{:else if view.name === 'tags'}
			{#if !choices}{@render wait()}
			{:else}
				{#if choices.tags.length}<div class="ticks">{#each choices.tags as t (t.id)}<label class="check"><input type="checkbox" value={t.id} bind:group={tags} />{t.name}</label>{/each}</div>{/if}
				<label class="field">New tag<input maxlength="40" autocomplete="off" bind:value={tag} /></label>
				<button class="btn pri" disabled={busy !== ''} onclick={() => doing('tags', { do: 'tags', tags, add: tag })}>{busy === 'tags' ? 'Saving…' : 'Save'}</button>
			{/if}
		{:else if view.name === 'add'}
			{#if !strays}{@render wait('Looking in its folder. This can take a minute.')}
			{:else if !strays.files.length}<p>{title?.app} already knows every file in <span class="path">{title?.folder}</span>.</p>
			{:else}
				<p class="soft">In {title?.folder}</p>
				<ul class="lines">
					{#each strays.files as f (f.n)}
						<li>
							<span>{f.name}</span><small>{f.note}</small>
							{#if title?.kind === 'movie'}
								<label class="check"><input type="radio" name="stray" checked={chosen[f.n] !== ''} onchange={() => (chosen = Object.fromEntries(strays!.files.map((x) => [x.n, x.n === f.n ? 'movie' : ''])))} />Use this file</label>
							{:else}
								<div class="which">
									<select aria-label="Season of {f.name}" bind:value={seasonOf[f.n]} onchange={() => (chosen[f.n] = '')}>{#each seasons as s (s)}<option value={s}>{s ? `Season ${s}` : 'Specials'}</option>{/each}</select>
									<select aria-label="Episode of {f.name}" bind:value={chosen[f.n]}>
										<option value="">Don’t add</option>
										{#if f.episodes.length > 1}<option value={f.episodes.join()}>Episodes {strays.episodes.filter((e) => f.episodes.includes(e.id)).map((e) => e.number).join(' and ')}</option>{/if}
										{#each strays.episodes.filter((e) => e.season === seasonOf[f.n]) as e (e.id)}<option value={String(e.id)}>{e.number}. {e.title}{e.hasFile ? ' (has a file)' : ''}</option>{/each}
									</select>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
				<button class="btn pri" disabled={busy !== '' || !adding.length} onclick={add}>{busy === 'add' ? 'One moment…' : adding.length > 1 ? `Add ${adding.length} files` : 'Add the file'}</button>
			{/if}
		{:else if view.name === 'remove' && title}
			{const amount = $derived(`${title.kind === 'movie' ? 'the file' : title.files === 1 ? '1 file' : `${title.files} files`}${title.size ? `, ${title.size}` : ''}`)}
			{#if title.files}
				<fieldset>
					<legend>What should happen to the files?</legend>
					<label class="check"><input type="radio" name="files" checked={keepFiles === true} onchange={() => (keepFiles = true)} /><span>Keep the files<small>{title.app} forgets {title.title}. It can still be watched.</small></span></label>
					<label class="check"><input type="radio" name="files" checked={keepFiles === false} onchange={() => (keepFiles = false)} /><span>Delete the files too<small>Removes {amount} from the server. Nobody can watch it anymore.</small></span></label>
				</fieldset>
			{:else}
				<label class="check"><input type="checkbox" checked={keepFiles === true} onchange={(e) => (keepFiles = e.currentTarget.checked ? true : null)} /><span>Take {title.title} out of {title.app}<small>There are no files yet, so nothing is lost.</small></span></label>
			{/if}
			<div class="acts">
				<button class="btn danger" disabled={busy !== '' || keepFiles === null} onclick={remove}>
					{busy === 'remove' ? 'Deleting…' : keepFiles === false ? `Delete ${title.title} and its files` : `Take ${title.title} out of ${title.app}`}
				</button>
				<button class="btn sec" onclick={done}>Cancel</button>
			</div>
		{/if}
	</div>
	<Toast form={m.said} />
</dialog>

<style>
	.all {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 14px;
		padding: 16px 20px calc(24px + env(safe-area-inset-bottom));
	}
	.all > * {
		max-width: 100%;
		overflow-wrap: anywhere;
	}
	.of {
		font-weight: 600;
	}
	.top img {
		flex: none;
		width: 74px;
		height: auto;
		margin-right: 6px;
		border-radius: 8px;
	}
	.top .big {
		align-self: center;
		font-size: clamp(28px, 4vw, 34px);
		line-height: 1.1;
	}
	.top {
		width: 100%;
		display: flex;
		align-items: flex-start;
		gap: 8px;
	}
	h2 {
		flex: 1;
		padding-top: 5px;
		font-size: 26px;
		line-height: 1.25;
		outline: none;
	}
	.round {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
	}
	.round:first-child {
		margin-left: -12px;
	}
	.round:last-child {
		margin-right: -10px;
	}
	.check {
		align-self: start;
	}
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 10px;
	}
	legend {
		padding: 0 0 8px;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.danger {
		min-height: 48px;
		height: auto;
		padding-block: 10px;
		white-space: normal;
	}
	.lines {
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.lines li {
		display: grid;
		gap: 2px;
		padding: 10px 0;
		border-top: 1px solid var(--line);
	}
	.lines small {
		font-size: 15px;
		color: var(--soft);
	}
	.field,
	.full,
	.ticks {
		width: 100%;
	}
	.ticks {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		max-height: 300px;
		overflow-y: auto;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chip {
		min-height: 40px;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 0 12px;
		border-radius: 8px;
		background: var(--card2);
		font-weight: 600;
	}
	.which {
		display: grid;
		grid-template-columns: 120px minmax(0, 1fr);
		gap: 8px;
		margin-top: 6px;
	}
	.which select {
		width: 100%;
		min-height: 44px;
		padding: 0 10px;
		border: 1px solid #55555b;
		border-radius: 8px;
		background: var(--bg);
	}
	.wait {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.spin {
		flex: none;
		width: 20px;
		height: 20px;
		border: 3px solid var(--line);
		border-top-color: var(--ink);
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
	/* Keeps its size while the list is filtered. */
	.long {
		height: 100dvh;
	}
	@media (min-width: 960px) {
		.wide {
			width: min(1360px, calc(100vw - 64px));
		}
	}
	@media (min-width: 700px) {
		.all {
			padding: 24px 32px 32px;
		}
	}
</style>
