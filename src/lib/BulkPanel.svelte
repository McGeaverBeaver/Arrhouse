<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { gigabytes } from './size.js';
	import { tasks } from './tasks.svelte.ts';
	import { MONITORS, MOST_SEARCHES, OPTIONS, TAGS, WAITS, type Bulk, type BulkChoices, type BulkSet, type Picked } from './types.js';
	/** Changes everything that is selected in the Library. Always says how many titles, and asks before it begins. */
	let { kind, app, picked, profiles, onbegin, onclose }: {
		kind: 'movie' | 'tv'; app: string; /** By their numbers. */ picked: ReadonlyMap<number, Picked>; profiles: { id: number; name: string }[];
		/** It has begun. */ onbegin: (removes: boolean) => void; onclose: () => void;
	} = $props();

	type What = 'search' | 'rename' | 'rescan' | 'remove';
	// What was selected when this opened. A title leaves the selection once it is done.
	const all = untrack(() => [...picked]);
	const word = (n: number) => `${n.toLocaleString('en')} ${kind === 'movie' ? (n === 1 ? 'movie' : 'movies') : n === 1 ? 'show' : 'shows'}`;
	const them = $derived(word(all.length));
	const bytes = all.reduce((n, [, t]) => n + t.size, 0);

	let what = $state<What | null>(null);
	// ---- What to set. Nothing is chosen at first, and what isn't stays as it is.
	const yes = { true: 'Yes', false: 'No' };
	let there = $state.raw<BulkChoices | null>(null);
	let missing = $state('');
	const menus = $derived<{ id: string; name: string; options: [value: string, name: string][] }[]>([
		{ id: 'monitored', name: 'Monitored', options: Object.entries(yes) },
		...(kind === 'tv' ? [{ id: 'monitors', name: 'Episodes to monitor', options: Object.entries(MONITORS) as [string, string][] }, { id: 'newSeasons', name: 'New seasons', options: Object.entries(OPTIONS.newSeasons) as [string, string][] }] : []),
		{ id: 'profile', name: 'Quality', options: profiles.map((p) => [String(p.id), p.name]) },
		...(kind === 'tv' ? [{ id: 'type', name: 'Type', options: Object.entries(OPTIONS.type) as [string, string][] }, { id: 'seasonFolders', name: 'Season folders', options: Object.entries(yes) }] : [{ id: 'from', name: 'Look for it from', options: Object.entries(OPTIONS.from) as [string, string][] }]),
		...(there ? [{ id: 'folder', name: 'Folder', options: there.folders.map((f): [string, string] => [f, f]) }, { id: 'tags', name: 'Tags', options: (Object.entries(TAGS) as [string, string][]).filter(([how]) => how !== 'remove' || there!.tags.length) }] : []),
		...(there?.cleanup ? [{ id: 'cleanup', name: 'Library cleanup', options: [['free', 'Usual rules'], ['protected', 'Never remove'], ...WAITS.map((d) => [String(d), `Remove in ${d} days`])] as [string, string][] }] : [])
	]);
	let to = $state<Record<string, string>>({});
	let sure = $state(false);
	let move = $state(true);
	let tags = $state<number[]>([]);
	let naming = $state(false);
	let tag = $state('');
	const named = $derived(naming && to.tags !== 'remove' ? tag.trim() : '');
	const count = $derived(Object.values(to).filter(Boolean).length);
	const leaves = $derived(Number(to.cleanup) || 0);
	const complete = $derived(count > 0 && (!to.tags || tags.length > 0 || named !== '') && (!leaves || sure));
	function wishes(): BulkSet {
		const options = Object.fromEntries((['newSeasons', 'type', 'seasonFolders', 'from'] as const).filter((o) => to[o]).map((o) => [o, to[o]]));
		return {
			...(to.monitored && { monitored: to.monitored === 'true' }), ...(to.monitors && { monitors: to.monitors as keyof typeof MONITORS }), ...(to.profile && { profile: Number(to.profile) }),
			...(Object.keys(options).length && { options }), ...(to.folder && { folder: { to: to.folder, move } }),
			...(to.tags && { tags: { how: to.tags as keyof typeof TAGS, ids: tags, add: named } }), ...(to.cleanup && { cleanup: leaves || (to.cleanup as 'free' | 'protected') })
		};
	}
	let files = $state<boolean | null>(null);
	let busy = $state(false);
	let problem = $state('');
	let task = $state<number | null>(null);
	let stopping = $state(false);
	/** How far it is. */
	const now = $derived(task === null ? null : (tasks.list?.find((t) => t.id === task) ?? null));
	/** One that is off the list went well. Before the first look it isn't known. */
	let seen = $state(false);
	$effect(() => {
		if (now) seen = true;
	});
	let dialog = $state<HTMLDialogElement>();
	let heading = $state<HTMLElement>();

	const choices = $derived<{ what: What; name: string; about: string }[]>([
		{ what: 'search', name: 'Search now', about: all.length > MOST_SEARCHES ? `At most ${MOST_SEARCHES} at once. Select fewer first.` : 'Looks for a copy of what is missing, or a better one.' },
		{ what: 'rename', name: 'Rename files', about: `Gives files the names that are set in ${app}.` },
		{ what: 'rescan', name: 'Refresh', about: 'Looks at the disk again, after files were added or removed by hand.' },
		{ what: 'remove', name: 'Remove', about: 'With or without their files.' }
	]);
	const asks: Record<What, string> = $derived({
		search: `Search for ${them}`, rename: `Rename the files of ${them}`, rescan: `Refresh ${them}`,
		remove: files ? `Delete ${them} and their files` : `Take ${them} out of ${app}`
	});
	const ready = $derived(!busy && (what !== 'remove' || (files !== null && (!files || sure))));

	function choose(next: What | null) {
		what = next;
		files = null;
		sure = false;
		heading?.focus();
	}
	/** The server does it from here, so this can be closed. */
	async function begin() {
		if (what ? !ready : !complete || busy) return;
		const change: Bulk = !what ? { do: 'set', set: wishes() } : what === 'remove' ? { do: 'remove', files: files! } : { do: what };
		busy = true;
		problem = '';
		try {
			const r = await fetch('/library/change', { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...change, kind, ids: all.map(([id]) => id), titles: all.map(([, t]) => t.title) }) });
			const answer = await r.json().catch(() => null);
			if (!r.ok) throw new Error(answer?.message);
			await tasks.look();
			task = answer.task;
			onbegin(change.do === 'remove');
		} catch (e) {
			// A failed connection says nothing useful, a refusal does.
			problem = e instanceof TypeError || !(e instanceof Error) || !e.message ? 'The site didn’t answer. Look in the Library whether it has begun before you try again.' : e.message;
		}
		busy = false;
		heading?.focus();
	}
	/** How it went was read here, so it doesn't have to stay on the list. */
	function close() {
		if (now && !tasks.open(now)) void tasks.look({ do: 'clear', id: now.id });
		onclose();
	}
	async function stop() {
		stopping = true;
		await tasks.look({ do: 'stop', id: task! });
		stopping = false;
	}
	onMount(() => {
		dialog?.showModal();
		void fetch(`/library/change?kind=${kind}`, { redirect: 'error' }).then(async (r) => {
			const answer = await r.json();
			if (r.ok) there = answer;
			else missing = answer.message;
		}).catch(() => (missing = 'Folders and tags can’t be read now.'));
		return tasks.watch(() => {});
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby="bulk" onclose={close} oncancel={(e) => busy && e.preventDefault()} onclick={(e) => e.target === dialog && !busy && dialog.close()}>
	<div class="all">
		<div class="top">
			{#if what && !busy && task === null}
				<button class="round" aria-label="Back" onclick={() => choose(null)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
			{/if}
			<h2 id="bulk" bind:this={heading} tabindex="-1">{what ? choices.find((c) => c.what === what)?.name : `Change ${them}`}</h2>
			{#if !busy}<button class="round" aria-label="Close" onclick={() => dialog?.close()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>{/if}
		</div>
		{#if task !== null}
			{#if now && tasks.open(now)}
				<p role="status">{now.note}</p>
				<progress max={now.total} value={now.done} aria-label="Progress"></progress>
				<p class="soft">You can close this. It goes on by itself.</p>
				<div class="acts"><button class="btn pri" onclick={() => dialog?.close()}>Close</button><button class="btn sec" disabled={now.stopping || stopping} onclick={stop}>Stop</button></div>
			{:else if !now && !seen}
				<p role="status">It has begun. You can close this.</p>
				<button class="btn pri" onclick={() => dialog?.close()}>Close</button>
			{:else}
				<p class={{ warn: now?.state === 'failed' }} role={now?.state === 'failed' ? 'alert' : 'status'}>{now?.note || 'Done.'}</p>
				<button class="btn pri" onclick={() => dialog?.close()}>Done</button>
			{/if}
		{:else if busy}
			<p role="status">One moment…</p>
		{:else if !what}
			<form onsubmit={(e) => { e.preventDefault(); void begin(); }}>
				{#each menus as r (r.id)}
					<label class={['row', to[r.id] && 'set']}><span>{r.name}</span>
						<select bind:value={() => to[r.id] ?? '', (v) => { to[r.id] = v; if (r.id === 'cleanup') sure = false; }}><option value="">No change</option>{#each r.options as [value, name] (value)}<option {value}>{name}</option>{/each}</select>
					</label>
					{#if r.id === 'folder' && to.folder}<label class="row sub switch"><span>Move the files too{#if !move}<small>Without it, the files have to be there already.</small>{/if}</span><input type="checkbox" bind:checked={move} /></label>{/if}
					{#if r.id === 'tags' && to.tags}
						<div class="tags">
							{#each there?.tags as t (t.id)}<label class={['chip', tags.includes(t.id) && 'on']}><input type="checkbox" value={t.id} bind:group={tags} />{t.name}</label>{/each}
							{#if to.tags !== 'remove'}
								{#if naming}<!-- svelte-ignore a11y_autofocus --><input class="new" aria-label="New tag" placeholder="New tag" maxlength="40" autocomplete="off" autofocus bind:value={tag} />
								{:else}<button type="button" class="chip" onclick={() => (naming = true)}>+ New tag</button>{/if}
							{/if}
						</div>
					{/if}
				{/each}
				{#if !there}<p class={missing ? 'warn' : 'soft'} role={missing ? 'alert' : 'status'}>{missing || 'One moment…'}</p>{/if}
				{#if leaves}<label class="check sure"><input type="checkbox" bind:checked={sure} /><span>Yes, remove {them}{bytes ? `, ${gigabytes(bytes)}` : ''}, in {leaves} days<small>Until then you can change your mind.</small></span></label>{/if}
				{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
				<button class="btn pri whole" disabled={!complete}>{count ? `Save ${count} ${count === 1 ? 'change' : 'changes'} for ${them}` : 'Nothing changed yet'}</button>
			</form>
			<div class="now">
				{#each choices as c (c.what)}<button class={['btn', c.what === 'remove' ? 'danger' : 'sec']} disabled={c.what === 'search' && all.length > MOST_SEARCHES} title={c.what === 'search' && all.length > MOST_SEARCHES ? c.about : undefined} onclick={() => choose(c.what)}>{c.name}</button>{/each}
			</div>
		{:else}
			{#if what === 'remove'}
				<fieldset>
					<legend>What should happen to the files of {them}?</legend>
					<label class="check"><input type="radio" name="files" checked={files === false} onchange={() => ((files = false), (sure = false))} /><span>Keep the files<small>{app} forgets the titles. They can still be watched.</small></span></label>
					<label class="check"><input type="radio" name="files" checked={files === true} onchange={() => (files = true)} /><span>Delete the files too<small>{bytes ? `Removes ${gigabytes(bytes)} from the server. Nobody can watch them anymore.` : 'There are no files yet, so nothing is lost.'}</small></span></label>
				</fieldset>
				{#if files}<label class="check sure"><input type="checkbox" bind:checked={sure} /><span>Yes, delete {them}{bytes ? `, ${gigabytes(bytes)}` : ''}<small>This can’t be undone.</small></span></label>{/if}
			{:else if what === 'rename'}<p>The files of <strong>{them}</strong> get the names that are set in {app}. Nothing is deleted, but the old names don’t come back.</p>
			{:else}<p>{choices.find((c) => c.what === what)?.about}</p>{/if}
			{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
			<div class="acts">
				<button class={['btn', what === 'remove' ? 'danger' : 'pri']} disabled={!ready} onclick={begin}>{asks[what]}</button>
				<button class="btn sec" onclick={() => choose(null)}>Cancel</button>
			</div>
		{/if}
	</div>
</dialog>

<style>
	.all {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		justify-items: start;
		gap: 16px;
		padding: 16px 20px calc(24px + env(safe-area-inset-bottom));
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
	form {
		width: 100%;
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 14px;
		min-height: 56px;
		border-top: 1px solid var(--line);
		font-weight: 600;
	}
	.row select {
		width: 52%;
		min-height: 44px;
		padding: 0 10px;
		border: 1px solid transparent;
		border-radius: 8px;
		background: var(--card2);
		color: var(--soft);
	}
	.set select {
		border-color: var(--acc);
		color: var(--ink);
	}
	.sub {
		border: 0;
		padding-left: 16px;
		font-weight: 500;
	}
	.sub small {
		display: block;
		font-size: 15px;
		font-weight: 400;
		color: var(--soft);
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 8px;
		padding: 2px 0 14px;
	}
	.chip {
		min-height: 44px;
		display: flex;
		align-items: center;
		padding: 0 16px;
		border: 1px solid var(--line);
		border-radius: 99px;
		font-size: 15px;
		cursor: pointer;
	}
	.chip input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.chip:has(:focus-visible) {
		outline: 3px solid var(--ink);
		outline-offset: 2px;
	}
	.chip.on {
		background: var(--acc);
		border-color: var(--acc);
		color: var(--on-acc);
		font-weight: 600;
	}
	.new {
		width: 160px;
		min-height: 44px;
		padding: 0 14px;
		border-radius: 99px;
	}
	.whole {
		width: 100%;
		margin-top: 16px;
	}
	form .sure,
	form .warn {
		margin-top: 12px;
	}
	.now {
		width: 100%;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		padding-top: 16px;
		border-top: 1px solid var(--line);
	}
	.now .danger {
		margin-left: auto;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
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
	.sure {
		align-self: start;
		width: 100%;
		padding: 10px 14px;
		border-radius: 10px;
		background: rgb(194 52 28 / 0.22);
	}
	.acts .btn {
		min-height: 48px;
		height: auto;
		padding-block: 10px;
		white-space: normal;
	}
	progress {
		width: 100%;
		height: 8px;
		accent-color: var(--acc);
	}
	@media (min-width: 700px) {
		.all {
			padding: 24px 32px 32px;
		}
	}
</style>
