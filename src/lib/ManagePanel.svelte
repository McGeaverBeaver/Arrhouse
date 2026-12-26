<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { WAITS, type Change, type Cleanup, type Managed, type ManagedEpisode, type Part, type Past, type Release, type Rename, type Step } from './types.js';
	import Releases from './Releases.svelte';
	import Remove from './Remove.svelte';
	import Toast from './Toast.svelte';
	import Why from './Why.svelte';

	let { at, start, onclose }: { at: string; start?: Part; onclose: () => void } = $props();
	const url = $derived(`/manage/title/${encodeURIComponent(at)}`);

	/** What the popup shows instead of the title itself. */
	type View = { name: 'pick'; part: Part; of: string } | { name: 'files'; part: Part; of: string; what: string } | { name: 'fix'; part: Part; of: string } | { name: 'remove' } | { name: 'leave' } | { name: 'names' } | { name: 'past' } | { name: 'gone'; message: string };
	type Found = { list: string; total: number; releases: Release[] };
	let view = $state.raw<View | null>(null);
	let title = $state.raw<Managed | null>(null);
	let problem = $state('');
	let said = $state.raw<{ ok: boolean; message: string } | null>(null);
	/** The button that is working. Everything waits for it. */
	let busy = $state('');
	let changed = false;

	let season = $state<number | null>(null);
	let episode = $state<number | null>(null);
	let list = $state.raw<ManagedEpisode[] | null>(null);
	let found = $state.raw<Found | null>(null);
	let keepFiles = $state<boolean | null>(null);

	let dialog = $state<HTMLDialogElement>();
	let heading = $state<HTMLElement>();
	const leaving = new AbortController();
	let looking: AbortController | null = null;

	async function call<T>(query: Record<string, string | number> = {}, signal = leaving.signal, body?: Change): Promise<T> {
		const q = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString();
		const r = await fetch(url + (q && `?${q}`), { signal, redirect: 'error', ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }).catch((e) => {
			throw new Error(signal.aborted ? '' : 'The site didn’t answer. Try again in a moment.', { cause: e });
		});
		const answer = await r.json().catch(() => null);
		if (!r.ok || !answer) throw new Error(answer?.message ?? 'The site didn’t answer. Try again in a moment.');
		return answer;
	}
	const words = (e: unknown) => (e instanceof Error ? e.message : '');

	let turn = 0;
	async function load() {
		const mine = ++turn;
		try {
			const now = await call<Managed>();
			// Another look was started in the meantime, and knows more.
			if (mine !== turn) return;
			title = now;
			problem = '';
		} catch (e) {
			problem = words(e);
		}
	}
	async function episodes(n: number) {
		try {
			const got = (await call<{ episodes: ManagedEpisode[] }>({ get: 'episodes', season: n })).episodes;
			if (season === n) list = got;
		} catch (e) {
			if (season === n) said = { ok: false, message: words(e) };
		}
	}
	async function act(id: string, body: Change): Promise<string> {
		if (busy) return '';
		busy = id;
		let message = '';
		try {
			message = (await call<{ message: string }>({}, leaving.signal, body)).message;
			changed = true;
			said = { ok: true, message };
		} catch (e) {
			said = { ok: false, message: words(e) };
		}
		if (body.do !== 'remove' || !message) await Promise.all([load(), season === null ? null : episodes(season)]);
		busy = '';
		return message;
	}

	// The browser has already changed these two, so they go back when the change is refused.
	async function monitor(box: HTMLInputElement, part: Part) {
		const on = box.checked;
		if (!(await act('monitor', { do: 'monitor', on, ...part }))) box.checked = !on;
	}
	async function quality(menu: HTMLSelectElement) {
		if (!(await act('profile', { do: 'profile', profile: Number(menu.value) })) && title) menu.value = String(title.profile);
	}

	function go(to: View | null) {
		looking?.abort();
		found = null;
		keepFiles = null;
		problem = '';
		view = to;
		dialog?.scrollTo(0, 0);
		heading?.focus();
	}
	async function pick(part: Part, of: string) {
		go({ name: 'pick', part, of });
		const mine = (looking = new AbortController());
		try {
			const got = await call<Found>({ get: 'releases', ...part }, mine.signal);
			if (looking === mine) found = got;
		} catch (e) {
			if (looking === mine) problem = words(e);
		}
	}
	async function get(r: Release) {
		if (found && (await act(`get-${r.n}`, { do: 'get', list: found.list, n: r.n }))) go(null);
	}
	let names = $state.raw<Rename[] | null>(null);
	let past = $state.raw<Past[] | null>(null);
	async function lookAt(what: 'names' | 'past') {
		go({ name: what });
		names = past = null;
		const mine = (looking = new AbortController());
		try {
			const got = await call<{ renames: Rename[]; past: Past[] }>({ get: what === 'names' ? 'renames' : 'past' }, mine.signal);
			if (looking === mine) [names, past] = [got.renames ?? null, got.past ?? null];
		} catch (e) {
			if (looking === mine) problem = words(e);
		}
	}
	const step = (id: string, what: Step) => act(`step-${id}`, { do: 'download', id, what });
	async function fix(part: Part) {
		if (await act('fix', { do: 'fix', ...part })) go(null);
	}
	async function files(part: Part) {
		if (await act('files', { do: 'files', ...part })) go(null);
	}
	async function remove() {
		if (!title || keepFiles === null) return;
		const message = await act('remove', { do: 'remove', id: title.id, files: !keepFiles });
		if (!message) return;
		said = null;
		go({ name: 'gone', message });
	}

	function openSeason(n: number) {
		season = season === n ? null : n;
		episode = null;
		list = null;
		if (season !== null) void episodes(season);
	}

	/** From a report: goes straight to what it is about. An episode is meant by its number there. */
	async function begin() {
		if (!start || !title || view) return;
		if (title.kind === 'movie') return void (title.files && go({ name: 'fix', part: {}, of: title.title }));
		const s = title.seasons.find((x) => x.number === start.season);
		if (!s) return;
		season = s.number;
		await episodes(s.number);
		const e = list?.find((x) => x.number === start.episode);
		if (!e || season !== s.number || view) return;
		episode = e.id;
		if (e.hasFile) go({ name: 'fix', part: { season: s.number, episode: e.id }, of: `${title.title}, ${s.name.toLowerCase()}, episode ${e.number}` });
	}

	let cleanup = $state.raw<Cleanup | null>(null);
	let cleanupProblem = $state('');
	let wait = $state(WAITS[0]);
	let watched = $state('');
	/** Only a hint, so nothing is said when Tautulli doesn't answer. */
	const lookAtWatched = () => call<{ watched: string }>({ get: 'watched' }).then((a) => (watched = a.watched), () => {});
	/** Asked for by itself, so a slow PrunerrXT doesn't hold up the rest. */
	async function lookAtCleanup() {
		try {
			cleanup = (await call<{ cleanup: Cleanup | null }>({ get: 'cleanup' })).cleanup;
			cleanupProblem = '';
		} catch (e) {
			cleanupProblem = words(e);
		}
	}
	async function clean(id: string, body: Change) {
		const worked = await act(id, body);
		await lookAtCleanup();
		return worked;
	}

	onMount(() => {
		void lookAtCleanup();
		void lookAtWatched();
		dialog?.showModal();
		let timer: ReturnType<typeof setTimeout>;
		// Each look starts after the last one has ended, so a slow answer isn't thrown away for a newer question.
		const again = () => (timer = setTimeout(async () => {
			if (title && !view && !busy && document.visibilityState === 'visible') await load();
			if (!leaving.signal.aborted) again();
		}, 10_000));
		void load().then(begin);
		// Downloads move on while this is open.
		again();
		return () => {
			clearTimeout(timer);
			leaving.abort();
			looking?.abort();
		};
	});
	function closed() {
		if (changed) void invalidateAll();
		onclose();
	}
</script>

{#snippet tools(part: Part, of: string, monitored: boolean, hasFiles: string)}
	{const id = $derived(`${part.season ?? ''}-${part.episode ?? ''}`)}
	<label class="check"><input type="checkbox" checked={monitored} disabled={busy !== ''} onchange={(e) => monitor(e.currentTarget, part)} /> Monitored</label>
	<div class="acts">
		<button class="btn sec" disabled={busy !== ''} onclick={() => act(`search${id}`, { do: 'search', ...part })}>{busy === `search${id}` ? 'Starting…' : 'Search for me'}</button>
		<button class="btn sec" disabled={busy !== ''} onclick={() => pick(part, of)}>Pick a download</button>
		{#if hasFiles && part.episode !== undefined}<button class="btn sec" disabled={busy !== ''} onclick={() => go({ name: 'fix', part, of })}>Fix a bad copy</button>{/if}
		{#if hasFiles}<button class="btn sec bad" disabled={busy !== ''} onclick={() => go({ name: 'files', part, of, what: hasFiles })}>{hasFiles.startsWith('the file') ? 'Delete the file' : 'Delete the files'}</button>{/if}
	</div>
{/snippet}

<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class={['sheet', view?.name === 'pick' && 'wide', found && found.releases.length > 8 && 'long']} bind:this={dialog} aria-labelledby="manage" onclose={closed} onclick={(e) => e.target === dialog && dialog?.close()}>
	<div class="all">
		<div class="top">
			{#if view && view.name !== 'gone'}
				<button class="round" aria-label="Back" onclick={() => go(null)}>
					<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
				</button>
			{/if}
			<h2 id="manage" bind:this={heading} tabindex="-1">
				{view?.name === 'pick' ? 'Pick a download' : view?.name === 'files' ? 'Delete files' : view?.name === 'fix' ? 'Fix a bad copy' : view?.name === 'names' ? 'Rename files' : view?.name === 'past' ? 'History' : view?.name === 'leave' ? 'Remove later' : view?.name === 'remove' ? `Delete ${title?.title}` : (title?.title ?? 'Manage')}
			</h2>
			<button class="round" aria-label="Close" onclick={() => dialog?.close()}>
				<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
			</button>
		</div>

		{#if view?.name === 'gone'}
			<p role="status">{view.message}</p>
			<button class="btn pri" onclick={() => dialog?.close()}>Done</button>
		{:else if view?.name === 'pick'}
			<p class="soft">For {view.of}</p>
			{#if problem}
				<p class="warn" role="alert">{problem}</p>
				<button class="btn sec" onclick={() => view?.name === 'pick' && pick(view.part, view.of)}>Search again</button>
			{:else if !found}
				<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>Asking every place {title?.app} searches. This can take a minute.</p>
			{:else}
				{#if found.releases.length}<Releases releases={found.releases} total={found.total} app={title?.app ?? 'It'} {busy} onget={get} />
				{:else}<p>Nothing was found. It may not be out yet, or the places {title?.app} searches don’t have it.</p>{/if}
			{/if}
		{:else if view?.name === 'names'}
			{#if problem}<p class="warn" role="alert">{problem}</p>
			{:else if !names}<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>One moment…</p>
			{:else if !names.length}<p>Every file already has the name that is set in {title?.app}.</p>
			{:else}
				<p>{names.length === 1 ? 'This file gets a new name' : `These ${names.length} files get new names`}. Nothing is deleted.</p>
				<ul class="lines">{#each names as n (n.from)}<li><small>{n.from}</small><span>{n.to}</span></li>{/each}</ul>
				<div class="acts">
					<button class="btn pri" disabled={busy !== ''} onclick={async () => (await act('rename', { do: 'rename' })) && go(null)}>{busy === 'rename' ? 'One moment…' : names.length === 1 ? 'Rename the file' : `Rename ${names.length} files`}</button>
					<button class="btn sec" onclick={() => go(null)}>Cancel</button>
				</div>
			{/if}
		{:else if view?.name === 'past'}
			{#if problem}<p class="warn" role="alert">{problem}</p>
			{:else if !past}<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>One moment…</p>
			{:else if !past.length}<p>Nothing has happened to it yet.</p>
			{:else}<ul class="lines">{#each past as p, i (i)}<li><span>{p.what}</span><small>{p.when}{p.name && ` · ${p.name}`}</small></li>{/each}</ul>{/if}
		{:else if view?.name === 'fix'}
			{const { part, of } = $derived(view)}
			<p>For a copy of <strong>{of}</strong> that won’t play, has the wrong sound or language, or is the wrong title.</p>
			<p>The file is deleted, {title?.app} never uses that same download again, and it looks for another one. Until that arrives, nobody can watch it.</p>
			<div class="acts">
				<button class="btn danger" disabled={busy !== ''} onclick={() => fix(part)}>{busy === 'fix' ? 'One moment…' : 'Delete it and find another'}</button>
				<button class="btn sec" onclick={() => go(null)}>Keep it</button>
			</div>
		{:else if view?.name === 'files'}
			{const { part, of, what } = $derived(view)}
			<p>This deletes {what} of <strong>{of}</strong> from the server. It stays in {title?.app}, so if it is monitored it can be downloaded again.</p>
			<div class="acts">
				<button class="btn danger" disabled={busy !== ''} onclick={() => files(part)}>{busy === 'files' ? 'Deleting…' : `Yes, delete ${what}`}</button>
				<button class="btn sec" onclick={() => go(null)}>Keep {what.startsWith('the file') ? 'it' : 'them'}</button>
			</div>
		{:else if view?.name === 'leave' && title}
			<p>{title.title} goes on PrunerrXT’s list. Everyone can watch it until then, and you can take it off the list at any time. After that PrunerrXT deletes it the way it is set up there{title.files && title.size ? `, which can free ${title.size}` : ''}.</p>
			<label class="field">Remove it in
				<select bind:value={wait}>{#each WAITS as d (d)}<option value={d}>{d} days</option>{/each}</select>
			</label>
			<div class="acts">
				<button class="btn danger" disabled={busy !== ''} onclick={async () => (await clean('leave', { do: 'leave', days: wait })) && go(null)}>{busy === 'leave' ? 'One moment…' : `Remove it in ${wait} days`}</button>
				<button class="btn sec" onclick={() => go(null)}>Keep it</button>
			</div>
		{:else if view?.name === 'remove' && title}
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
				<button class="btn sec" onclick={() => go(null)}>Cancel</button>
			</div>
		{:else if !title}
			{#if problem}<p class="warn" role="alert">{problem}</p>{:else}<p class="wait" role="status"><span class="spin" aria-hidden="true"></span>One moment…</p>{/if}
		{:else}
			{const t = $derived(title)}
			<p class="soft">{t.copy}{#if watched}<br />{watched}{/if}</p>
			{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
			{#each t.problems.filter((p) => busy !== `step-${p.id}`) as p (p.id)}
				<div class="going">
					<div><strong>{p.title}</strong>{#if p.back}<p class="warn">{p.back}</p>{/if}<p class={p.likely ? 'good' : 'warn'}>{p.reason}</p><Why problem={p} /></div>
					<div class="acts">
						{#if p.waiting && page.data.admin}<button class={['btn', p.likely ? 'pri' : 'sec']} disabled={busy !== ''} onclick={() => step(p.id, 'import')}>Complete import</button><a class="btn sec" href="/activity/pick?id={p.id}">Pick the right {p.id.startsWith('sonarr') ? 'show' : 'movie'}</a>{/if}
						{#if p.canRetry && p.waiting}<Remove title={p.title} what="Get another release" ask="Delete it and get another" words press={() => step(p.id, 'again')} />
						{:else if p.canRetry}<button class="btn sec" disabled={busy !== ''} onclick={() => step(p.id, 'again')}>Get another release</button>{/if}
						<Remove title={p.title} what={p.waiting ? 'Delete download' : 'Remove'} words press={() => step(p.id, 'remove')} />
					</div>
				</div>
			{/each}
			{#each t.downloads.slice(0, 3) as d (d.id)}
				<div class="going">
					<div><strong>{d.title}</strong><p class="soft">{d.percent}% · {d.note}</p></div>
					<div class="acts">
						{#if d.canPause}<button class="btn sec" disabled={busy !== ''} onclick={() => step(d.id, d.paused ? 'resume' : 'pause')}>{d.paused ? 'Resume' : 'Pause'}</button>{/if}
						{#if d.canMove}<button class="btn sec" disabled={busy !== ''} onclick={() => step(d.id, 'up')}>Move up</button>{/if}
						{#if d.canRetry}<Remove title={d.title} what="Another copy" words press={() => step(d.id, 'again')} />{/if}
						<Remove title={d.title} words press={() => step(d.id, 'remove')} />
					</div>
				</div>
			{/each}
			{#if t.downloads.length > 3}{#if page.data.admin}<a class="txt" href="/activity">See all {t.downloads.length} in Activity</a>{:else}<p class="soft">And {t.downloads.length - 3} more downloads.</p>{/if}{/if}

			<section>
				<label class="field">Quality
					<select disabled={busy !== ''} value={t.profile} onchange={(e) => quality(e.currentTarget)}>
						{#each t.profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
					</select>
				</label>
				<label class="check"><input type="checkbox" checked={t.monitored} disabled={busy !== ''} onchange={(e) => monitor(e.currentTarget, {})} /><span>Monitored<small>{t.app} keeps looking for {t.kind === 'movie' ? 'it, or for a better copy' : 'new episodes and better copies'}.</small></span></label>
				<div class="acts">
					<button class="btn pri" disabled={busy !== ''} onclick={() => act('search', { do: 'search' })}>{busy === 'search' ? 'Starting…' : t.kind === 'movie' ? 'Search for me' : 'Search for all monitored'}</button>
					{#if t.kind === 'movie'}<button class="btn sec" disabled={busy !== ''} onclick={() => pick({}, t.title)}>Pick a download</button>{/if}
					{#if t.kind === 'movie' && t.files}<button class="btn sec" disabled={busy !== ''} onclick={() => go({ name: 'fix', part: {}, of: t.title })}>Fix a bad copy</button>{/if}
				</div>
			</section>

			{#if t.seasons.length}
				<section class="seasons">
					<h3>Seasons and episodes</h3>
					{#each t.seasons as s (s.number)}
						<div class={['season', season === s.number && 'on']}>
							<button class="row" aria-expanded={season === s.number} onclick={() => openSeason(s.number)}>
								<span><strong>{s.name}</strong><small>{s.have} of {s.total} {s.total === 1 ? 'episode' : 'episodes'}{s.size && ` · ${s.size}`}{s.monitored ? '' : ' · not monitored'}</small></span>
								<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
							</button>
							{#if season === s.number}
								{const name = $derived(`${t.title}, ${s.name.toLowerCase()}`)}
								<div class="inside">
									{@render tools({ season: s.number }, name, s.monitored, s.have ? `${s.have === 1 ? 'the file' : `all ${s.have} files`}${s.size && ` (${s.size})`}` : '')}
									{#each list ?? [] as e (e.id)}
										<div class={['episode', episode === e.id && 'on']}>
											<button class="row" aria-expanded={episode === e.id} onclick={() => (episode = episode === e.id ? null : e.id)}>
												<span><strong>{e.number}. {e.title || 'No name yet'}</strong><small>{e.note}{e.monitored ? '' : ' · not monitored'}</small></span>
												<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
											</button>
											{#if episode === e.id}<div class="inside">{@render tools({ season: s.number, episode: e.id }, `${name}, episode ${e.number}`, e.monitored, e.hasFile ? 'the file' : '')}</div>{/if}
										</div>
									{:else}
										{#if !list}<p class="wait"><span class="spin" aria-hidden="true"></span>One moment…</p>{/if}
									{/each}
								</div>
							{/if}
						</div>
					{/each}
				</section>
			{/if}

			<section>
				<h3>Files and history</h3>
				<div class="acts">
					{#if t.files}<button class="btn sec" disabled={busy !== ''} onclick={() => lookAt('names')}>Rename files</button>{/if}
					<button class="btn sec" disabled={busy !== ''} onclick={() => act('rescan', { do: 'rescan' })}>{busy === 'rescan' ? 'One moment…' : 'Look at the disk again'}</button>
					<button class="btn sec" disabled={busy !== ''} onclick={() => lookAt('past')}>History</button>
				</div>
			</section>

			{#if cleanup || cleanupProblem}
				<section>
					<h3>Library cleanup</h3>
					{#if cleanup}
						<p class="soft">{cleanup.note}</p>
						<div class="acts">
							{#if cleanup.state === 'protected'}
								{#if !cleanup.fixed}<button class="btn sec" disabled={busy !== ''} onclick={() => clean('protect', { do: 'protect', on: false })}>Stop protecting it</button>{/if}
							{:else}
								<button class="btn sec" disabled={busy !== ''} onclick={() => clean('protect', { do: 'protect', on: true })}>{busy === 'protect' ? 'One moment…' : 'Never remove it'}</button>
								{#if cleanup.state === 'queued'}<button class="btn sec" disabled={busy !== ''} onclick={() => clean('stay', { do: 'stay' })}>Take it off the list</button>
								{:else}<button class="btn sec bad" disabled={busy !== ''} onclick={() => go({ name: 'leave' })}>Remove it later</button>{/if}
							{/if}
						</div>
					{:else}<p class="warn">PrunerrXT can’t be read. {cleanupProblem}</p>{/if}
				</section>
			{/if}

			<section>
				<div class="acts">
					{#if t.kind === 'movie' && t.files}<button class="btn sec bad" disabled={busy !== ''} onclick={() => go({ name: 'files', part: {}, of: t.title, what: `the file${t.size && ` (${t.size})`}` })}>Delete only the file</button>{/if}
					<button class="btn sec bad" disabled={busy !== ''} onclick={() => go({ name: 'remove' })}>Delete this {t.kind}</button>
				</div>
			</section>
		{/if}
	</div>
	<Toast form={said} />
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
	section {
		width: 100%;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 14px;
		padding-top: 18px;
		border-top: 1px solid var(--line);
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
	.bad {
		color: #ffb4a3;
	}
	.danger {
		background: #c2341c;
		color: #fff;
		min-height: 48px;
		height: auto;
		padding-block: 10px;
		white-space: normal;
	}
	.going {
		width: 100%;
		display: grid;
		gap: 10px;
		padding-top: 14px;
		border-top: 1px solid var(--line);
	}
	.seasons {
		gap: 0;
	}
	.seasons h3 {
		margin-bottom: 6px;
	}
	.row {
		width: 100%;
		min-height: 60px;
		padding: 8px 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		text-align: left;
	}
	.row small {
		display: block;
		font-size: 15px;
		color: var(--soft);
	}
	.row svg {
		flex: none;
		color: var(--soft);
	}
	.on > .row svg {
		transform: rotate(180deg);
	}
	.season + .season,
	.episode {
		border-top: 1px solid var(--line);
	}
	.inside {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		padding-bottom: 14px;
	}
	.season > .inside {
		padding-left: 14px;
		border-left: 2px solid var(--line);
		margin-bottom: 14px;
	}
	.season > .inside > .episode:last-child .inside {
		padding-bottom: 0;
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
