<script lang="ts">
	import { keep } from '#lib/keep.ts';
	import { inPage, shrink, type Look } from '#lib/look.ts';
	import { RANGE, USUAL, type Motion, type Wall } from '#lib/motion.ts';
	let { data, form } = $props();
	let welcome = $derived(data.site.welcome);
	let line = $derived(data.site.tagline !== '');
	let hinted = $derived(data.site.hint !== '');

	let posters = $derived(data.posters?.on ?? false);
	/** Posters to show before it is saved, and what went wrong with getting them. */
	let tried = $state.raw<string[] | null>(null);
	let getting = $state(false);
	let few = $state('');
	const wall = $derived(posters ? (data.posters?.wall ?? tried) : null);
	async function tryThem() {
		few = '';
		if (!posters || wall || getting) return;
		getting = true;
		const answer = await fetch('/manage/appearance/posters').then((r) => r.json() as Promise<{ wall: string[] | null }>).catch(() => null);
		getting = false;
		tried = answer?.wall ?? null;
		if (!answer) few = 'The posters can’t be shown right now.';
		else if (!tried) few = 'There aren’t enough posters yet. Until there are, the sign-in page stays as it is.';
	}

	let fields = $state<HTMLFormElement>();
	let logoFile = $state<HTMLInputElement>();
	let backFile = $state<HTMLInputElement>();
	/** Picked and not saved yet. */
	let logo = $state('');
	let background = $state('');
	let problem = $state('');
	/** What the words say that aren't saved yet. */
	let typed = $state.raw<{ name: string; tagline: string; hint: string }>();
	/** How the posters lie and move. A picture stands still. */
	const kind = $derived<Wall>(wall ? 'posters' : 'drawn');
	const still = $derived(!wall && !!(background || data.site.background));
	let popup = $state<HTMLDialogElement>();
	/** What the sliders say while the popup is open. */
	let moving = $state<Motion>();
	/** What the page said already when it was opened. */
	let before = $state.raw<typeof form>(null);
	const look = $derived<Look>({
		name: typed?.name ?? data.site.name, welcome, tagline: !line ? '' : (typed?.tagline ?? data.tagline), hint: !hinted ? '' : (typed?.hint ?? data.hint),
		logo: logo || data.site.logo, background: background || data.site.background, wall,
		motion: moving ? { ...data.site.motion, [kind]: moving } : data.site.motion
	});

	const SLIDERS = ([['angle', 'Angle'], ['depth', 'Perspective'], ['speed', 'Speed']] as const).map(([name, label]) => ({ name, label, least: RANGE[name][0], most: RANGE[name][1], step: RANGE[name][2] }));
	function adjust() {
		before = form;
		moving = { ...data.site.motion[kind] };
		popup?.showModal();
	}
	$effect(() => {
		if (form?.ok) popup?.close();
	});

	function type() {
		const said = new FormData(fields);
		const words = (field: 'name' | 'tagline' | 'hint') => String(said.get(field) ?? '').trim() || data.defaults[field];
		typed = { name: words('name'), tagline: words('tagline'), hint: words('hint') };
	}
	async function pickLogo() {
		const file = logoFile?.files?.[0];
		logo = file ? await inPage(file).catch(() => '') : '';
	}
	let turn = 0;
	async function pickBackground() {
		const mine = ++turn;
		const input = backFile!;
		const file = input.files?.[0];
		problem = background = '';
		if (!file) return;
		const small = await shrink(file);
		const shown = small && (await inPage(small).catch(() => ''));
		// Another one was picked in the meantime.
		if (mine !== turn) return;
		if (!small || !shown) {
			input.value = '';
			problem = 'That picture can’t be read. Pick a PNG, JPEG or WebP.';
			return;
		}
		const files = new DataTransfer();
		files.items.add(small);
		input.files = files.files;
		background = shown;
	}
	function undo() {
		turn++;
		backFile!.value = '';
		background = '';
	}
	// What was picked is saved now, and would be sent again with the next change.
	$effect(() => {
		if (!form?.ok) return;
		for (const input of [logoFile, backFile]) if (input) input.value = '';
		logo = background = '';
		typed = undefined;
	});

	/** The frames, and a tab with the whole page. */
	const previews = new Set<Window>();
	function hear(e: MessageEvent) {
		if (e.origin !== location.origin || e.data !== 'look' || !e.source) return;
		previews.add(e.source as Window);
		(e.source as Window).postMessage($state.snapshot(look), location.origin);
	}
	$effect(() => {
		const now = $state.snapshot(look);
		for (const w of previews) {
			if (w.closed) previews.delete(w);
			else w.postMessage(now, location.origin);
		}
	});
	/** Each is drawn at its real size and made smaller, so it is the page as it will be. */
	const SCREENS = [
		{ on: 'computer', width: 1440, height: 810 },
		{ on: 'phone', width: 390, height: 844 }
	];
	let widths = $state([0, 0]);
	let shown = $state(0);
</script>

<svelte:window onmessage={hear} />

<form method="POST" enctype="multipart/form-data" bind:this={fields} oninput={type} {@attach keep}>
	<div class="panel">
		<header><h2>Name</h2></header>
		<div class="field"><input name="name" aria-label="Site name" value={data.site.name} maxlength="40" placeholder={data.defaults.name} /></div>
	</div>
	<div class="panel">
		<header><h2>Logo</h2><p>PNG, JPEG, WebP or SVG, up to 2 MB.</p></header>
		<div class="logo">
			<img src={logo || data.site.logo} alt="Current logo" />
			<input bind:this={logoFile} name="logo" type="file" aria-label="Logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" onchange={pickLogo} />
			{#if data.site.logo !== data.defaults.logo}<button class="txt" form="restore" name="what" value="logo">Use the original logo</button>{/if}
		</div>
	</div>
	<div class="panel">
		<header><h2>Accent colour</h2></header>
		<div><input name="accent" type="color" aria-label="Accent colour" value={data.site.accent} /></div>
	</div>
	<div class="panel">
		<header><h2>Welcome on the sign-in page</h2></header>
		<div><label class="switch"><input type="checkbox" name="welcome" aria-label="Welcome on the sign-in page" bind:checked={welcome} /></label></div>
	</div>
	<div class="panel">
		<header><h2>Line on the sign-in page</h2></header>
		<div class="line">
			<label class="switch"><input type="checkbox" name="line" aria-label="Line on the sign-in page" bind:checked={line} /></label>
			<!-- What it said is kept while it is off. -->
			<div class="field" style:display={line ? null : 'none'}><input name="tagline" aria-label="What the line says" defaultValue={data.tagline} maxlength="100" placeholder={data.defaults.tagline} /></div>
		</div>
	</div>
	{#if data.hints}
		<div class="panel">
			<header><h2>Hint under the sign-in buttons</h2></header>
			<div class="line">
				<label class="switch"><input type="checkbox" name="hinted" aria-label="Hint under the sign-in buttons" bind:checked={hinted} /></label>
				<div class="field" style:display={hinted ? null : 'none'}><input name="hint" aria-label="What the hint says" defaultValue={data.hint} maxlength="160" placeholder={data.defaults.hint} /></div>
			</div>
		</div>
	{/if}
	{#if data.posters}
		<div class="panel">
			<header><h2>Library posters on the sign-in page</h2><p>Anyone who opens the site can see them.</p></header>
			<div class="stack">
				<input type="hidden" name="backdrop" />
				<label class="switch"><input type="checkbox" name="posters" aria-label="Library posters on the sign-in page" bind:checked={posters} onchange={tryThem} /></label>
				{#if posters && getting}<p class="soft" role="status">Getting some posters…</p>{:else if posters && few}<p class="warn" role="alert">{few}</p>{/if}
			</div>
		</div>
	{/if}
	<div class="panel">
		<header><h2>Background of the sign-in page</h2><p>PNG, JPEG or WebP. Anyone can see it.</p></header>
		<div class="stack">
			<div class="logo">
				<input bind:this={backFile} name="background" type="file" aria-label="Background of the sign-in page" accept="image/png,image/jpeg,image/webp" onchange={pickBackground} />
				{#if background}<button type="button" class="txt" onclick={undo}>Undo</button>
				{:else if data.site.background}<button class="txt" form="restore" name="what" value="background">Use the original background</button>{/if}
			</div>
			{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
			<div class="previews">
				{#each SCREENS as s, i (s.on)}
					<div class="screen" style="--w: {s.width}; --h: {s.height}" bind:clientWidth={widths[i]}>
						{#if widths[i]}<iframe src="/manage/appearance/preview" title="The sign-in page on a {s.on}" tabindex="-1" width={s.width} height={s.height} style:transform="scale({widths[i] / s.width})"></iframe>{/if}
					</div>
				{/each}
			</div>
			<!-- The new tab asks this one what was picked. -->
			<div><a class="btn sec" href="/manage/appearance/preview" target="_blank" rel="opener">See it full size</a></div>
		</div>
	</div>
	{#if !still}
		<div class="panel">
			<header><h2>Moving posters</h2></header>
			<div><button type="button" class="btn sec" aria-haspopup="dialog" onclick={adjust}>Angle and speed</button></div>
		</div>
	{/if}
	<div class="panel stack">
		{#if form?.message}<p class={form.ok ? 'good' : 'warn'} role="status">{form.message}</p>{/if}
		<div><button class="btn pri" formaction="?/save">Save</button></div>
	</div>
	<!-- In the form, so Save keeps whatever else was changed on the page too. -->
	<!-- A click on the dimmed page around the dialog lands on the dialog itself. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<dialog class="sheet" bind:this={popup} aria-labelledby="moving" onclose={() => (moving = undefined)} onclick={(e) => e.target === popup && popup?.close()}>
		{#if moving}
			<div class="moving">
				<h2 id="moving">Moving posters</h2>
				<div class="screen" style="--w: 1440; --h: 810" bind:clientWidth={shown}>
					{#if shown}<iframe src="/manage/appearance/preview" title="The sign-in page" tabindex="-1" width="1440" height="810" style:transform="scale({shown / 1440})"></iframe>{/if}
				</div>
				<input type="hidden" name="wall" value={kind} />
				{#each SLIDERS as { name, label, least, most, step } (name)}
						<label class="slide">{label}<input type="range" {name} min={least} max={most} {step} bind:value={moving[name]} /></label>
				{/each}
				{#if form && !form.ok && form !== before}<p class="warn" role="alert">{form.message}</p>{/if}
				<div class="acts">
					<button class="btn pri" formaction="?/save">Save</button>
					<button class="btn sec" type="button" onclick={() => popup?.close()}>Cancel</button>
					<button class="txt" type="button" onclick={() => (moving = { ...USUAL[kind] })}>Reset</button>
				</div>
			</div>
		{/if}
	</dialog>
</form>
<!-- A form of its own, because Enter in a field presses the first button of its form. -->
<form id="restore" method="POST" action="?/restore" hidden {@attach keep}></form>

<style>
	.moving {
		display: grid;
		gap: 18px;
		padding: 24px 20px calc(24px + env(safe-area-inset-bottom));
	}
	.slide {
		display: grid;
		grid-template-columns: 110px 1fr;
		align-items: center;
		min-height: 44px;
	}
	.slide input {
		width: 100%;
		height: 44px;
		margin: 0;
		accent-color: var(--acc);
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 16px;
	}
	.line .field {
		flex: 1 1 260px;
	}
	.logo {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 20px;
	}
	img {
		height: 96px;
		max-width: 200px;
		object-fit: contain;
	}
	/* As wide as they need to be equally high. */
	.previews {
		display: flex;
		gap: 14px;
		max-width: 720px;
	}
	.screen {
		position: relative;
		flex: calc(var(--w) / var(--h)) 1 0;
		aspect-ratio: var(--w) / var(--h);
		overflow: hidden;
		border-radius: 10px;
		background: var(--bg);
		box-shadow: 0 0 0 1px var(--line);
	}
	iframe {
		position: absolute;
		border: 0;
		transform-origin: 0 0;
		pointer-events: none;
	}
	/* Beside its heading, not under it. */
	.panel:first-child {
		padding-top: 6px;
		border-top: 0;
	}
	input[type='color'] {
		width: 96px;
		height: 48px;
		padding: 4px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--bg);
	}
</style>
