<script lang="ts">
	import { between, noMarking } from './between.ts';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { Managing, sharing, type View } from './managing.svelte.ts';
	import { MONITORS, OPTIONS, WAITS, type Cleanup, type ManagedEpisode, type ManagedFile, type ManagedSeason, type Monitors, type Option, type Sharing } from './types.js';
	import ManageGoing from './ManageGoing.svelte';
	import ManageSheet from './ManageSheet.svelte';
	import More from './More.svelte';
	import Tasks from './Tasks.svelte';
	import Toast from './Toast.svelte';
	/** The page of a title while somebody manages it: everything that Sonarr or Radarr can do to one title. */
	let { at }: { at: string } = $props();
	const m = new Managing(untrack(() => at));
	const t = $derived(m.title);
	const off = $derived(m.busy !== '');
	let view = $state.raw<View | null>(null);
	let watched = $state('');
	let gone = false;

	// ---- Seasons and episodes.
	let season = $state<number | null>(null);
	let episode = $state<number | null>(null);
	/** What was looked up so far, by season. */
	let lists = $state.raw<Record<number, ManagedEpisode[]>>({});
	let selecting = $state(false);
	const picked = new SvelteSet<number>();
	const all = $derived(Object.values(lists).flat());
	const chosen = $derived(all.filter((e) => picked.has(e.id)));

	async function look(n: number) {
		try {
			const got = (await m.call<{ episodes: ManagedEpisode[] }>({ get: 'episodes', season: n })).episodes;
			lists = { ...lists, [n]: got };
		} catch (e) {
			if (season === n) m.said = { ok: false, message: e instanceof Error ? e.message : '' };
		}
	}
	m.also = async () => {
		// The others are looked up again once they are opened, unless something in them is selected.
		const keep = Object.keys(lists).map(Number).filter((n) => n === season || lists[n].some((e) => picked.has(e.id)));
		await Promise.all([...keep.map(look), lookAtCleanup(true)]);
	};
	function open(n: number) {
		season = season === n ? null : n;
		episode = null;
		if (season !== null) void look(season);
	}
	function select(on: boolean) {
		selecting = on;
		picked.clear();
		last = null;
		episode = null;
		if (on && season === null && t?.seasons.length) open(t.seasons[0].number);
	}
	/** Where a press with Shift goes on from. */
	let last: { id: number; on: boolean } | null = null;
	const put = (id: number, on: boolean) => void (on ? picked.add(id) : picked.delete(id));
	function flip(id: number, list: ManagedEpisode[], shift: boolean) {
		const some = shift && last ? between(list, (e) => e.id === last!.id, (e) => e.id === id) : [];
		if (some.length) return some.forEach((e) => put(e.id, last!.on));
		last = { id, on: !picked.has(id) };
		put(id, last.on);
	}
	async function many(what: 'search' | 'on' | 'off') {
		if (await m.act(`many-${what}`, { do: 'many', episodes: [...picked], what })) select(false);
	}

	const day = (iso: string) => {
		if (!iso) return '';
		const d = new Date(iso);
		return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
	};
	const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	const out = (e: ManagedEpisode) => e.airs !== '' && Date.parse(e.airs) <= Date.now();
	const stand = (e: ManagedEpisode) => (e.percent !== null ? ['going', `Downloading ${e.percent}%`] : e.hasFile ? ['good', e.note] : e.note === 'Missing' ? ['warn', 'Missing'] : ['soft', e.note]);
	const nameOf = (s: ManagedSeason, e?: ManagedEpisode) => `${t!.title}, ${s.name.toLowerCase()}${e ? `, episode ${e.number}` : ''}`;
	const filesOf = (n: number, size: string) => `${n === 1 ? 'the file' : `all ${n} files`}${size && ` (${size})`}`;
	const describe = (f: ManagedFile, of: string) => (view = { name: 'details', of, id: f.id, quality: f.quality, languages: f.languages.map((l) => l.id) });

	// ---- Library cleanup.
	let cleanup = $state.raw<Cleanup | null>(null);
	let cleanupProblem = $state('');
	let asked = false;
	/** Asked for by itself, so a slow PrunerrXT doesn't hold up the rest. */
	async function lookAtCleanup(again = false) {
		// Nothing there the first time means that it isn't connected, or doesn't know this title.
		if (again && asked && !cleanup && !cleanupProblem) return;
		try {
			cleanup = (await m.call<{ cleanup: Cleanup | null }>({ get: 'cleanup' })).cleanup;
			cleanupProblem = '';
		} catch (e) {
			cleanupProblem = e instanceof Error ? e.message : '';
		}
		asked = true;
	}
	async function clean(menu: HTMLSelectElement) {
		const to = menu.value;
		menu.value = cleanup!.state;
		if (to === 'protected') await m.act('set', { do: 'protect', on: true });
		else if (to === 'free') await m.act('set', cleanup!.state === 'protected' ? { do: 'protect', on: false } : { do: 'stay' });
		else view = { name: 'leave', days: Number(to) };
	}

	const LABELS: Record<Option, string> = { newSeasons: 'New seasons', type: 'Type', seasonFolders: 'Season folders', from: 'Look for it from' };
	const less = $derived(
		t && [
			...(t.kind === 'movie' ? [{ name: 'Pick a download', press: () => (view = { name: 'pick', part: {}, of: t.title }) }] : []),
			{ name: 'Refresh', press: () => m.act('rescan', { do: 'rescan' }) },
			...(t.files ? [{ name: 'Rename files', press: () => (view = { name: 'names' }) }] : []),
			{ name: 'Add files', press: () => (view = { name: 'add' }) },
			{ name: 'History', press: () => (view = { name: 'past', part: {}, of: t.title }) }
		]
	);

	/** Opens what the address is about, such as an episode with a problem. */
	async function begin() {
		const q = page.url.searchParams;
		const s = t?.seasons.find((x) => String(x.number) === q.get('season'));
		if (!s) return;
		season = s.number;
		await look(s.number);
		const e = lists[s.number]?.find((x) => String(x.number) === q.get('episode'));
		if (!e) return;
		episode = e.id;
		await tick();
		document.getElementById(`e${e.id}`)?.scrollIntoView({ block: 'center' });
	}
	onMount(() => {
		void m.load().then(begin);
		void lookAtCleanup();
		// Only a hint, so nothing is said when Tautulli doesn't answer.
		void m.call<{ watched: string }>({ get: 'watched' }).then((a) => (watched = a.watched), () => {});
		const stop = m.watch(() => view !== null);
		return () => {
			stop();
			if (m.changed && !gone) void invalidateAll();
		};
	});
	function closed() {
		gone = view?.name === 'gone';
		view = null;
		if (gone) void goto('/library');
	}
</script>

{#snippet mark(on: boolean, name: string, change: (on: boolean) => void)}
	<button class="ic mark" aria-pressed={on} aria-label="Monitored: {name}" title={on ? 'Monitored' : 'Not monitored'} disabled={off} onclick={() => change(!on)}>
		<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12v16l-6-4.500L6 20Z" /></svg>
	</button>
{/snippet}
{#snippet glass(label: string, press: () => void)}
	<button class="ic" aria-label={label} title="Search" disabled={off} onclick={press}>
		<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500" /><path d="m15.500 15.500 5 5" /></svg>
	</button>
{/snippet}
{#snippet pick(label: string, press: () => void)}
	<button class="ic wide" aria-label={label} title="Pick a download" disabled={off} onclick={press}>
		<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7M17 13v7M14 17l3 3 3-3" /></svg>
	</button>
{/snippet}
{#snippet chevron()}
	<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
{/snippet}
{#snippet fileButtons(f: ManagedFile, part: { season?: number; episode?: number }, of: string, size: string, also: Sharing[] = [])}
	<button class="btn sec" disabled={off} onclick={() => (view = { name: 'fix', part, of, also })}>Fix a bad copy</button>
	<button class="btn sec" disabled={off} onclick={() => describe(f, of)}>Quality and language</button>
	<button class="btn danger far" disabled={off} onclick={() => (view = { name: 'files', part, of, what: `the file${size && ` (${size})`}`, also })}>Delete file</button>
{/snippet}

<div class="pad mode">
	{#if !t}
		{#if m.problem}<p class="warn" role="alert">{m.problem}</p>{:else}<p class="soft" role="status">One moment…</p>{/if}
	{:else}
		<p class="soft">{[t.copy, watched].filter(Boolean).join(' · ')}</p>
		{#if m.problem}<p class="warn" role="alert">{m.problem}</p>{/if}
		<div class="tools">
			<button class="btn pri" disabled={off} onclick={() => m.act('search', { do: t.kind === 'show' && t.missing ? 'missing' : 'search' })}>{m.busy === 'search' ? 'Starting…' : t.kind === 'show' && t.missing ? `Search for missing (${t.missing})` : 'Search'}</button>
			{#each less ?? [] as i (i.name)}<button class="btn sec wide" disabled={off} onclick={() => i.press()}>{i.name}</button>{/each}
			<span class="phone"><More label="More for {t.title}" items={less ?? []} disabled={off} /></span>
			<button class="btn danger far" disabled={off} onclick={() => (view = { name: 'remove' })}>Remove</button>
		</div>
		<Tasks about="{t.kind === 'movie' ? 'radarr' : 'sonarr'}-{t.id}" onend={() => void Promise.all([m.load(), m.also()])} />
		<ManageGoing {m} />

		<div class="cols">
			{#if t.kind === 'movie'}
				<section>
					<h2>File</h2>
					{#if t.file}
						<div class="file">
							<h3>{t.file.qualityName || 'Unknown quality'}</h3>
							<p class="soft">{t.file.about}</p>
							{#if t.file.name}<p class="path">{t.file.name}</p>{/if}
							<div class="acts">{@render fileButtons(t.file, {}, t.title, t.size)}</div>
						</div>
					{:else}<p class="soft file">No file yet</p>{/if}
				</section>
			{:else}
				<section>
					<div class="head">
						<h2>Seasons</h2>
						{#if !selecting}<More label="What to monitor" says="Monitor" disabled={off} items={Object.entries(MONITORS).map(([how, name]) => ({ name, press: () => m.act('set', { do: 'monitors', how: how as Monitors }) }))} />{/if}
						<button class="btn sec" aria-pressed={selecting} onclick={() => select(!selecting)}>{selecting ? 'Stop' : 'Select'}</button>
					</div>
					{#each t.seasons as s (s.number)}
						{const list = $derived(lists[s.number])}
						<div class="season">
							<div class="row">
								{@render mark(s.monitored, s.name, (on) => m.act('set', { do: 'monitor', on, season: s.number }))}
								<button class="open" aria-expanded={season === s.number} onclick={() => open(s.number)}>
									{@render chevron()}<span><strong>{s.name}</strong><small>{s.have} of {s.total} {s.total === 1 ? 'episode' : 'episodes'}{s.size && ` · ${s.size}`}</small></span>
								</button>
								{@render glass(`Search for ${s.name}`, () => m.act('set', { do: 'search', season: s.number }))}
								{@render pick(`Pick a download for ${s.name}`, () => (view = { name: 'pick', part: { season: s.number }, of: nameOf(s) }))}
								<More label="More for {s.name}" disabled={off} items={[
									{ name: 'Pick a download', press: () => (view = { name: 'pick', part: { season: s.number }, of: nameOf(s) }) },
									...(s.have ? [{ name: 'Rename files', press: () => (view = { name: 'names', season: s.number }) }] : []),
									{ name: 'History', press: () => (view = { name: 'past', part: { season: s.number }, of: nameOf(s) }) },
									...(s.have ? [{ name: 'Delete files', bad: true, press: () => (view = { name: 'files', part: { season: s.number }, of: nameOf(s), what: filesOf(s.have, s.size) }) }] : [])
								]} />
							</div>
							{#if season === s.number}
								{#if !list}<p class="soft wait" role="status">One moment…</p>
								{:else if !list.length}<p class="soft wait">No episodes yet</p>
								{:else}
									<ul class="episodes">
										{#if selecting}
											{const n = $derived(list.filter((e) => picked.has(e.id)).length)}
											<li><label class="every"><input type="checkbox" checked={n === list.length} indeterminate={n > 0 && n < list.length} onchange={(x) => { for (const e of list) if (x.currentTarget.checked) picked.add(e.id); else picked.delete(e.id); }} />All episodes</label></li>
										{/if}
										{#each list as e (e.id)}
											{const [tone, says] = $derived(stand(e))}
											<li id="e{e.id}">
												<div class="row">
													{#if selecting}<input type="checkbox" aria-label="Select episode {e.number}" checked={picked.has(e.id)} onmousedown={noMarking} onclick={(x) => flip(e.id, list, x.shiftKey)} onchange={(x) => (x.currentTarget.checked = picked.has(e.id))} />
													{:else}{@render mark(e.monitored, `episode ${e.number}`, (on) => m.act('set', { do: 'monitor', on, season: s.number, episode: e.id }))}{/if}
													<button class="open" tabindex={selecting ? -1 : undefined} aria-expanded={selecting ? undefined : episode === e.id} onmousedown={selecting ? noMarking : undefined} onclick={(x) => (selecting ? flip(e.id, list, x.shiftKey) : (episode = episode === e.id ? null : e.id))}>
														{#if !selecting}{@render chevron()}{/if}<span class="n">{e.number}</span>
														<span class="name"><b>{e.title || 'No name yet'}</b><small><span class={tone}>{says}</span>{!e.hasFile && e.airs ? ` · ${day(e.airs)}` : ''}</small></span>
														<span class="wide date">{day(e.airs)}</span><span class={['wide says', tone]}>{says}</span>
													</button>
													{#if !selecting}
														<span class="wide">{@render glass(`Search for episode ${e.number}`, () => m.act('set', { do: 'search', season: s.number, episode: e.id }))}</span>
														{@render pick(`Pick a download for episode ${e.number}`, () => (view = { name: 'pick', part: { season: s.number, episode: e.id }, of: nameOf(s, e) }))}
													{/if}
												</div>
												{#if episode === e.id && !selecting}
													{const part = $derived({ season: s.number, episode: e.id })}
													<div class="more">
														{#if e.file}{#if e.file.name}<p class="path">{e.file.name}</p>{/if}<p class="soft">{e.file.about}</p>{/if}
														{#if e.airs}<p class="soft">{out(e) ? 'Aired' : 'Airs'} {day(e.airs)}, {time(e.airs)}</p>{/if}
														<div class="acts">
															<button class="btn sec" disabled={off} onclick={() => m.act('set', { do: 'search', ...part })}>Search</button>
															<button class="btn sec" disabled={off} onclick={() => (view = { name: 'pick', part, of: nameOf(s, e) })}>Pick a download</button>
															<button class="btn sec" disabled={off} onclick={() => (view = { name: 'past', part, of: nameOf(s, e) })}>History</button>
															{#if e.file}{@render fileButtons(e.file, part, nameOf(s, e), '', sharing(s.number, list, [e.id]))}{/if}
														</div>
													</div>
												{/if}
											</li>
										{/each}
									</ul>
								{/if}
							{/if}
						</div>
					{/each}
				</section>
			{/if}

			<section>
				<h2>Settings</h2>
				<div class="set">
					<label class="switch"><span>Monitored</span><input type="checkbox" checked={t.monitored} disabled={off} onchange={(e) => m.tick(e.currentTarget, (on) => ({ do: 'monitor', on }))} /></label>
					<label><span>Quality</span>
						<select disabled={off} value={t.profile} onchange={(e) => m.choose(e.currentTarget, String(t.profile), (v) => ({ do: 'profile', profile: Number(v) }))}>
							{#each t.profiles as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
						</select>
					</label>
					{#each Object.keys(OPTIONS) as Option[] as name (name)}
						{const now = $derived(t.options[name])}
						{#if name === 'seasonFolders' && now !== undefined}
							<label class="switch"><span>{LABELS[name]}</span><input type="checkbox" checked={now === 'true'} disabled={off} onchange={(e) => m.tick(e.currentTarget, (on) => ({ do: 'option', name, value: String(on) }))} /></label>
						{:else if now !== undefined}
							<label><span>{LABELS[name]}</span>
								<select disabled={off} value={now} onchange={(e) => m.choose(e.currentTarget, now, (value) => ({ do: 'option', name, value }))}>
									{#if !(now in OPTIONS[name])}<option value={now}>{now}</option>{/if}
									{#each Object.entries(OPTIONS[name]) as [value, says] (value)}<option {value}>{says}</option>{/each}
								</select>
							</label>
						{/if}
					{/each}
					<div><span>Folder<small class="path">{t.folder}</small></span><button class="btn sec" disabled={off} aria-label="Change folder" onclick={() => (view = { name: 'folder' })}>Change</button></div>
					<div><span>Tags<small>{t.tagNames.join(', ') || 'None'}</small></span><button class="btn sec" disabled={off} aria-label="Change tags" onclick={() => (view = { name: 'tags' })}>Change</button></div>
					{#if cleanup}
						<label><span>Library cleanup{#if cleanup.state === 'queued' || cleanup.fixed}<small>{cleanup.note}</small>{/if}</span>
							<select disabled={off || cleanup.fixed} value={cleanup.state} onchange={(e) => clean(e.currentTarget)}>
								{#if cleanup.state === 'queued'}<option value="queued">On the list</option>{/if}
								<option value="free">Usual rules</option><option value="protected">Never remove</option>
								{#if cleanup.state === 'free'}{#each WAITS as d (d)}<option value={d}>Remove in {d} days</option>{/each}{/if}
							</select>
						</label>
					{:else if cleanupProblem}<p class="warn">PrunerrXT can’t be read. {cleanupProblem}</p>{/if}
				</div>
			</section>
		</div>
	{/if}
</div>

{#if selecting}
	<div class="bar" role="group" aria-label="What to do with the selected episodes">
		<strong role="status">{picked.size} selected</strong>
		<button class="btn sec" disabled={off || !picked.size} onclick={() => many('search')}>Search</button>
		<button class="btn sec" disabled={off || !picked.size} onclick={() => many('on')}>Monitor</button>
		<button class="btn sec" disabled={off || !picked.size} onclick={() => many('off')}>Don’t monitor</button>
		<button class="btn danger" disabled={off || !chosen.some((e) => e.hasFile)} onclick={() => (view = { name: 'many', episodes: [...picked], files: chosen.filter((e) => e.hasFile).length, also: Object.entries(lists).flatMap(([n, list]) => sharing(Number(n), list, [...picked])) })}>Delete files</button>
	</div>
{/if}
{#if view}<ManageSheet {m} bind:view onclose={closed} />{:else}<Toast form={m.said} />{/if}

<style>
	.mode {
		position: relative;
		z-index: 1;
		margin-top: 14px;
	}
	.tools,
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.tools {
		margin: 16px 0;
		padding-top: 16px;
		border-top: 1px solid var(--line);
	}
	.head h2 {
		flex: 1;
	}
	.btn {
		min-height: 44px;
		padding: 0 14px;
		font-size: 15px;
	}
	.far {
		margin-left: auto;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 36px;
		margin-top: 26px;
	}
	.season + .season {
		border-top: 1px solid var(--line);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 4px;
		min-height: 64px;
	}
	.open {
		flex: 1;
		min-width: 0;
		align-self: stretch;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 0;
		text-align: left;
	}
	.open strong {
		font-size: 18px;
	}
	small {
		display: block;
		font-size: 14px;
		font-weight: 400;
		line-height: 1.4;
		color: var(--soft);
	}
	.chev {
		flex: none;
		color: var(--soft);
	}
	[aria-expanded='true'] > .chev {
		transform: rotate(180deg);
	}
	.ic {
		flex: none;
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		border-radius: 8px;
		color: #d4d4d4;
	}
	.mark[aria-pressed='true'] svg {
		fill: var(--acc);
		stroke: var(--acc);
	}
	.mark[aria-pressed='false'] {
		color: #8b8b92;
	}
	.episodes {
		margin: 0 0 14px;
		padding: 2px 8px;
		list-style: none;
		border-radius: 10px;
		background: #18181b;
	}
	.episodes li + li {
		border-top: 1px solid #29292e;
	}
	.episodes .row {
		min-height: 52px;
	}
	.episodes input {
		flex: none;
		width: 22px;
		height: 22px;
		margin: 0 11px;
		accent-color: var(--acc);
	}
	.every {
		display: flex;
		align-items: center;
		min-height: 48px;
		font-weight: 600;
		cursor: pointer;
	}
	.n {
		flex: none;
		width: 24px;
		text-align: right;
		font-variant-numeric: tabular-nums;
		color: var(--soft);
	}
	.name {
		flex: 1;
		min-width: 0;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.name b {
		font-weight: 600;
	}
	.going {
		color: #8fc1f2;
		font-weight: 600;
	}
	.more {
		display: grid;
		gap: 8px;
		padding: 2px 4px 14px;
		font-size: 15px;
	}
	.more .acts,
	.file .acts {
		gap: 8px;
		margin-top: 4px;
	}
	.path {
		font-size: 14px;
		color: var(--soft);
		overflow-wrap: anywhere;
	}
	.wait {
		padding: 4px 0 18px 50px;
	}
	.file {
		display: grid;
		gap: 8px;
		margin-top: 14px;
	}
	.set {
		margin-top: 8px;
	}
	.set > * {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		min-height: 58px;
		padding: 6px 0;
	}
	.set > * + * {
		border-top: 1px solid var(--line);
	}
	.set > * > span {
		min-width: 0;
		font-weight: 600;
	}
	.set select {
		flex: none;
		max-width: 60%;
		min-height: 44px;
		padding: 0 10px;
		border: 1px solid #55555b;
		border-radius: 8px;
		background: var(--bg);
	}
	.bar {
		position: sticky;
		z-index: 7;
		bottom: calc(84px + env(safe-area-inset-bottom));
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin: 24px var(--side) 0;
		padding: 10px 14px;
		border: 1px solid var(--line);
		border-radius: 12px;
		background: var(--card2);
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.5);
	}
	.bar strong {
		flex: 1 0 100%;
	}
	@media (hover: hover) {
		.ic:hover:enabled {
			background: rgb(255 255 255 / 0.1);
		}
	}
	@media (max-width: 899px) {
		.wide {
			display: none;
		}
		.more .btn:not(.far),
		.bar .btn {
			flex: 1 1 40%;
		}
	}
	@media (min-width: 900px) {
		.phone,
		.name small {
			display: none;
		}
		.cols {
			grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
			gap: 64px;
		}
		.episodes .row {
			min-height: 48px;
		}
		.episodes .ic {
			width: 40px;
			height: 42px;
		}
		.date {
			flex: none;
			width: 96px;
			font-size: 15px;
			color: var(--soft);
		}
		.says {
			flex: none;
			width: 190px;
			font-size: 15px;
		}
		.more {
			padding-left: 72px;
		}
		.bar {
			bottom: 20px;
		}
		.bar strong {
			flex: 1;
		}
	}
</style>
