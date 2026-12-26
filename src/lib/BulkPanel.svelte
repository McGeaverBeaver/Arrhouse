<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { gigabytes } from './size.js';
	import { chunkFor, MOST_SEARCHES, type Bulk, type Picked } from './types.js';
	/** Changes everything that is selected in the Library. Always says how many titles, and asks before it begins. */
	let { kind, app, picked, profiles, ondone, onclose }: {
		kind: 'movie' | 'tv'; app: string; /** By their numbers. */ picked: ReadonlyMap<number, Picked>; profiles: { id: number; name: string }[];
		/** What is finished by now. */ ondone: (ids: number[], removed: boolean) => void; onclose: () => void;
	} = $props();

	type What = 'on' | 'off' | 'search' | 'profile' | 'rename' | 'rescan' | 'remove';
	const ICONS: Record<What, string> = {
		on: 'M5 4h14v16l-7-4-7 4z', off: 'M5 5v15l7-4 7 4V10M9 4h10v2M4 4l16 16', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4', profile: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M8 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5',
		rename: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', rescan: 'M20 12a8 8 0 1 1-2.500-5.800M20 4v5h-5', remove: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13'
	};
	// What was selected when this opened. A title leaves the selection once it is done.
	const all = untrack(() => [...picked]);
	const word = (n: number) => `${n.toLocaleString('en')} ${kind === 'movie' ? (n === 1 ? 'movie' : 'movies') : n === 1 ? 'show' : 'shows'}`;
	const them = $derived(word(all.length));
	const bytes = all.reduce((n, [, t]) => n + t.size, 0);

	let what = $state<What | null>(null);
	let profile = $state(untrack(() => profiles[0]?.id ?? 0));
	let files = $state<boolean | null>(null);
	let sure = $state(false);
	let busy = $state(false);
	let done = $state(0);
	let result = $state.raw<{ ok: boolean; message: string } | null>(null);
	let stopped = false;
	let dialog = $state<HTMLDialogElement>();
	let heading = $state<HTMLElement>();

	const choices = $derived<{ what: What; name: string; about: string }[]>([
		{ what: 'on', name: 'Monitor', about: `${app} keeps looking for them and for better copies.` },
		{ what: 'off', name: 'Stop monitoring', about: 'What is here stays. Nothing new is looked for.' },
		{ what: 'search', name: 'Search now', about: all.length > MOST_SEARCHES ? `At most ${MOST_SEARCHES} at once. Select fewer first.` : 'Looks for a copy of what is missing, or a better one.' },
		{ what: 'profile', name: 'Change the quality', about: 'Counts from the next search.' },
		{ what: 'rename', name: 'Rename files', about: `Gives files the names that are set in ${app}.` },
		{ what: 'rescan', name: 'Look at the disk again', about: 'After files were added or removed by hand.' },
		{ what: 'remove', name: 'Remove', about: 'With or without their files.' }
	]);
	const asks: Record<What, string> = $derived({
		on: `Monitor ${them}`, off: `Stop monitoring ${them}`, search: `Search for ${them}`, profile: `Change the quality of ${them}`, rename: `Rename the files of ${them}`, rescan: `Look again at ${them}`,
		remove: files ? `Delete ${them} and their files` : `Take ${them} out of ${app}`
	});
	const ends: Record<What, (n: string) => string> = {
		on: (n) => `${n} are monitored now.`, off: (n) => `${n} aren’t monitored anymore.`, search: (n) => `${app} is searching for ${n}. What it finds shows up as a download.`, profile: (n) => `${n} have another quality now.`,
		rename: (n) => `${app} is renaming the files of ${n}. That can take a while.`, rescan: (n) => `${app} is looking at ${n} again. That can take a while.`,
		remove: (n) => (files ? `${n} and their files were deleted. They leave this site once ${page.data.server} notices.` : `${n} were taken out of ${app}. Their files are still there.`)
	};
	const one = (s: string) => (all.length === 1 ? s.replace(/^(1 \w+(?: and their files)?) (are|aren’t|have|were)/, (_, n: string, v: string) => `${n} ${{ are: 'is', 'aren’t': 'isn’t', have: 'has', were: 'was' }[v]}`).replaceAll('their', 'its').replace('Their', 'Its').replace('They leave', 'It leaves') : s);
	const ready = $derived(!busy && (what !== 'remove' || (files !== null && (!files || sure))));

	function choose(to: What | null) {
		what = to;
		files = null;
		sure = false;
		heading?.focus();
	}
	async function begin() {
		if (!what || !ready) return;
		const change: Bulk = what === 'on' || what === 'off' ? { do: 'monitor', on: what === 'on' } : what === 'profile' ? { do: 'profile', profile: Number(profile) } : what === 'remove' ? { do: 'remove', files: files! } : { do: what };
		busy = true;
		const size = chunkFor(kind, change.do);
		// One call after another, so a long list can't run into a time limit.
		try {
			for (let i = 0; i < all.length && !stopped; i += size) {
				const some = all.slice(i, i + size);
				const ids = some.map(([id]) => id);
				const r = await fetch('/library/change', { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...change, kind, ids, titles: some.map(([, t]) => t.title) }) });
				const answer = await r.json().catch(() => null);
				if (!r.ok) throw new Error(answer?.message);
				done += ids.length;
				ondone(ids, change.do === 'remove');
			}
			result = { ok: true, message: stopped && done < all.length ? `Stopped after ${done} of ${them}.` : one(ends[what](them)) };
		} catch (e) {
			// A failed connection says nothing useful, a refusal does.
			const why = e instanceof TypeError || !(e instanceof Error) || !e.message ? 'The site didn’t answer. Reload the page to see how far it got.' : e.message;
			result = { ok: false, message: `${done ? `${done} of ${them} are done. ` : ''}${why}` };
		}
		busy = false;
		heading?.focus();
	}
	onMount(() => {
		dialog?.showModal();
		return () => (stopped = true);
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sheet" bind:this={dialog} aria-labelledby="bulk" onclose={onclose} oncancel={(e) => busy && e.preventDefault()} onclick={(e) => e.target === dialog && !busy && dialog.close()}>
	<div class="all">
		<div class="top">
			{#if what && !busy && !result}
				<button class="round" aria-label="Back" onclick={() => choose(null)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
			{/if}
			<h2 id="bulk" bind:this={heading} tabindex="-1">{what ? choices.find((c) => c.what === what)?.name : `Change ${them}`}</h2>
			{#if !busy}<button class="round" aria-label="Close" onclick={() => dialog?.close()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>{/if}
		</div>
		{#if result}
			<p class={{ warn: !result.ok }} role={result.ok ? 'status' : 'alert'}>{result.message}</p>
			<button class="btn pri" onclick={() => dialog?.close()}>Done</button>
		{:else if busy}
			<p role="status">{done} of {them} done…</p>
			<progress max={all.length} value={done} aria-label="Progress"></progress>
			{#if all.length > chunkFor(kind, what === 'remove' || what === 'search' ? what : 'rescan')}<button class="btn sec" onclick={() => (stopped = true)}>Stop after this part</button>{/if}
		{:else if !what}
			<ul>
				{#each choices as c (c.what)}
					<li><button class={{ bad: c.what === 'remove' }} disabled={c.what === 'search' && all.length > MOST_SEARCHES} onclick={() => choose(c.what)}>
						<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={ICONS[c.what]} /></svg>
						<span><strong>{c.name}</strong><small>{c.about}</small></span>
					</button></li>
				{/each}
			</ul>
		{:else}
			{#if what === 'remove'}
				<fieldset>
					<legend>What should happen to the files of {them}?</legend>
					<label class="check"><input type="radio" name="files" checked={files === false} onchange={() => ((files = false), (sure = false))} /><span>Keep the files<small>{app} forgets the titles. They can still be watched.</small></span></label>
					<label class="check"><input type="radio" name="files" checked={files === true} onchange={() => (files = true)} /><span>Delete the files too<small>{bytes ? `Removes ${gigabytes(bytes)} from the server. Nobody can watch them anymore.` : 'There are no files yet, so nothing is lost.'}</small></span></label>
				</fieldset>
				{#if files}<label class="check sure"><input type="checkbox" bind:checked={sure} /><span>Yes, delete {them}{bytes ? `, ${gigabytes(bytes)}` : ''}<small>This can’t be undone.</small></span></label>{/if}
			{:else if what === 'profile'}
				<label class="field">Quality for {them}<select bind:value={profile}>{#each profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}</select></label>
			{:else if what === 'rename'}<p>The files of <strong>{them}</strong> get the names that are set in {app}. Nothing is deleted, but the old names don’t come back.</p>
			{:else}<p>{choices.find((c) => c.what === what)?.about}</p>{/if}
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
	ul {
		width: 100%;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		border-top: 1px solid var(--line);
	}
	li button {
		width: 100%;
		min-height: 64px;
		padding: 10px 0;
		display: flex;
		align-items: center;
		gap: 16px;
		text-align: left;
	}
	li svg {
		flex: none;
		color: var(--soft);
	}
	li strong {
		font-weight: 600;
		font-size: 17px;
	}
	li small {
		display: block;
		font-size: 15px;
		color: var(--soft);
	}
	.bad,
	.bad svg {
		color: #ffb4a3;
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
	.field {
		width: 100%;
	}
	.danger {
		background: #c2341c;
		color: #fff;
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
