<script lang="ts">
	import Fuel from '#lib/Fuel.svelte';
	import Results from '#lib/Results.svelte';
	import type { Results as Page } from '#lib/server/tester.ts';
	import type { Piece } from '#lib/fromplex.ts';
	import type { Capacity } from '#lib/types.ts';
	import { afterNavigate } from '$app/navigation';
	import { onDestroy } from 'svelte';
	import { factsOf, inShort, type Fact } from '#lib/plays.ts';
	import { pretend, runTest, TestError, WHYS, type Found, type Ran, type Why } from '#lib/runtest.ts';
	import { judge, KINDS, RATINGS, SECONDS, stats, type Outcome, type Plays } from '#lib/streaming.ts';
	let { data } = $props();

	// Which services this page may ask is settled when the browser loads it. Coming from another page of the site doesn't do that.
	afterNavigate(({ type }) => type !== 'enter' && location.reload());

	/** This person's own, with the one that just ended. */
	let earlier = $derived(data.mine);

	let phase = $state<'start' | 'queue' | 'run' | 'done'>('start');
	let stage = $state('');
	let done = $state(0);
	let problem = $state('');
	let outcome = $state.raw<Outcome>();
	let found = $state.raw<Found[]>([]);
	let plex = $state(false);
	let why = $state<Why>();
	let facts = $state.raw<Fact[]>([]);
	let at = $state('');
	/** Whether Plex itself is well. Comes last, and stays away when Plex doesn't say. */
	let health = $state.raw<{ healthy: boolean; why?: string } | null>(null);
	let capacity = $state.raw<Capacity | null>(null);
	let stop: AbortController | undefined;
	onDestroy(() => stop?.abort());

	const rating = $derived(outcome ? RATINGS[outcome.level] : RATINGS[4]);
	/** Gets sharper while it runs, and stays the way the result is. */
	const picture = $derived(phase === 'done' ? outcome!.level + 1 : phase === 'run' ? Math.min(5, 1 + Math.floor(done * 5)) : 5);
	const left = $derived(Math.max(1, Math.ceil((1 - done) * SECONDS)));
	const relayed = $derived(found.some((f) => f.how === 'relay'));
	/** Plex or Jellyfin, when this device didn't get to it. */
	const lost = $derived(found.find((f) => !f.ok && f.runs !== undefined));
	const HOW = { own: '', direct: 'Over the internet', home: 'Over the home network', relay: 'Only through Plex’s relay' };
	const missing = $derived(found.filter((f) => !f.ok && !f.unsure));
	/** Not every browser says which network it is on. Then a phone that isn't at home is taken to be on mobile data. */
	const network = $derived(facts.find((f) => f.name === 'Network')?.value ?? '');
	const mobile = $derived(network ? network.startsWith('Mobile data') : !data.atHome && /Android|iPhone/.test(navigator.userAgent));
	const MARKS: Record<Plays, [string, string]> = {
		Smooth: ['M5 12.500l4.500 4.500L19 7.500', '#8fd3a5'], 'Some pauses': ['M9 6v12M15 6v12', '#f2c879'],
		'Keeps stopping': ['M9 6v12M15 6v12', '#ff9d8a'], 'Won’t play': ['M7 7l10 10M17 7L7 17', '#ff9d8a']
	};

	/** Drawn for this page: a server and a globe. Never Plex's own logo, which is a trademark. */
	const SERVER = 'M5.500 4h13A1.500 1.500 0 0 1 20 5.500v4a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 9.500v-4A1.500 1.500 0 0 1 5.500 4zM5.500 13h13a1.500 1.500 0 0 1 1.500 1.500v4a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 18.500v-4A1.500 1.500 0 0 1 5.500 13zM7.500 7.500v.1M7.500 16.500v.1M12 7.500h4.500M12 16.500h4.500';
	const GLOBE = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.500 2.500 3.800 5.500 3.800 9s-1.300 6.500-3.800 9M12 3c-2.500 2.500-3.800 5.500-3.800 9s1.300 6.500 3.800 9';

	const post = (path: string, body: object = {}) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

	async function start() {
		stop?.abort();
		const mine = (stop = new AbortController());
		problem = '';
		done = 0;
		try {
			let ticket = '';
			let files: Piece[] = [];
			while (!ticket) {
				const r = await post('/test/start').catch(() => null);
				if (mine.signal.aborted) return;
				if (r?.status === 401) return location.reload();
				if (!r?.ok) throw new TestError('This site didn’t answer. Try again in a moment.');
				const said = (await r.json()) as { ticket?: string; files?: Piece[]; full?: true };
				if (said.full) throw new TestError('You have tested a lot this hour. Try again later.');
				if (!said.ticket) {
					phase = 'queue';
					await new Promise((next) => setTimeout(next, 2500));
					if (mine.signal.aborted) return;
				}
				ticket = said.ticket ?? '';
				files = said.files ?? [];
			}
			phase = 'run';
			const tell = (p: { stage: string; done: number }) => ([stage, done] = [p.stage, p.done]);
			const ran: Ran = data.demo ? await pretend(data.places, tell, mine.signal) : await runTest(ticket, files, data.places, data.atHome, tell, mine.signal);
			outcome = judge(ran.measured);
			found = ran.found;
			plex = ran.plex;
			why = ran.why;
			facts = await factsOf().catch(() => []);
			if (mine.signal.aborted) return;
			at = new Date().toLocaleTimeString('en-US', { timeStyle: 'short' });
			health = capacity = null;
			phase = 'done';
			const last = await post('/test/done', { ticket, outcome, missing: missing.map((f) => f.name), relay: relayed, plex, why: ran.why, facts }).then((r) => (r.ok ? r.json() : null), () => null).catch(() => null);
			if (!mine.signal.aborted) [health, capacity] = [last?.health ?? null, last?.capacity ?? null];
			const now = await fetch('/settings/test/results').then((r) => (r.ok ? (r.json() as Promise<Page>) : null)).catch(() => null);
			if (now) earlier = now;
		} catch (error) {
			if (mine.signal.aborted) return;
			problem = error instanceof TestError ? error.message : 'Something went wrong. Try again.';
			phase = 'start';
		}
	}
</script>

<section class="hero" aria-label="Streaming test">
	<img src="/test/{picture}.webp" alt="" />
	<div class="on" aria-live="polite">
		{#if phase === 'start'}
			<h2>Will movies play well here?</h2>
			<p>A 20-second test on this device.</p>
			{#if problem}<p class="warn" role="alert">{problem}</p>{/if}
			<div><button class="btn pri big" onclick={start}>Start the test</button></div>
		{:else if phase === 'queue'}
			<h2>One moment…</h2>
			<p>Someone else is testing. Yours starts next.</p>
		{:else if phase === 'run'}
			<h2>Testing…</h2>
			<p>{stage}</p>
			<div class="bar" role="progressbar" aria-label="Test" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.floor(done * 10) * 10}><span style:width="{Math.min(100, done * 100 + 14)}%"></span><span class="played" style:width="{done * 100}%"></span></div>
			<p class="left" aria-live="off">{left} {left === 1 ? 'second' : 'seconds'} left</p>
		{:else}
			<h2 class="word" style:color={rating.color}>{rating.name}</h2>
			<p class="line">{rating.line}</p>
			<ol class="scale" aria-label="From worst to best">
				{#each RATINGS as r, i (r.name)}
					<li class={{ on: i === outcome!.level }} aria-current={i === outcome!.level ? 'true' : undefined}><span style:background={i <= outcome!.level ? rating.color : null}></span>{r.name}</li>
				{/each}
			</ol>
		{/if}
	</div>
</section>

{#if phase === 'start' || phase === 'queue'}
	<div class="notes">
		{#if data.places.length}
			<p><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /></svg><span><strong>At home?</strong> Choose Allow if your browser asks about your network.</span></p>
		{/if}
		<p><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2" /></svg><span><strong>On mobile data?</strong> Uses up to 200 MB.</span></p>
		<p class="who">Admins can see your result.</p>
	</div>
{:else if phase === 'run'}
	<p class="soft notes">Keep this page open.</p>
{:else if outcome}
	<div class="after">
		<section>
			<h3>What should play</h3>
			<ul class="rows">
				{#each KINDS as k, i (k.name)}
					{const how = $derived(outcome.plays[i])}
					<li class="still">
						<span class="main"><strong>{k.name}</strong><span class="soft">{k.about}</span></span>
						<span class="how" style:color={MARKS[how][1]}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={MARKS[how][0]} /></svg>{how}</span>
					</li>
				{/each}
			</ul>
			{#if inShort(facts)}<p class="soft">{inShort(facts)}</p>{/if}
			{#if outcome.level < 3}
				<div class="tip"><h3>What usually helps</h3><p>{mobile ? 'Find a better signal, or pick a lower quality.' : 'Move closer to your Wi-Fi, plug in a cable, or pick a lower quality.'}</p></div>
			{/if}
		</section>
		<section>
			{#if found.length}
				<h3>What this device can reach</h3>
				<ul class="rows">
					{#each found as f (f.name)}
						<li class="still short"><span class="main"><strong>{f.name}</strong>{#if f.how && HOW[f.how]}<span class="soft">{HOW[f.how]}</span>{/if}</span><span class={['how', f.unsure ? 'soft' : f.how === 'relay' ? 'warn' : f.ok ? 'good' : 'bad']}>{#if !f.unsure}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={f.how === 'relay' ? 'M12 5v9M12 18.500v.1' : f.ok ? MARKS.Smooth[0] : MARKS['Won’t play'][0]} /></svg>{/if}{f.unsure ? 'Couldn’t check' : f.how === 'relay' ? 'Low quality' : f.ok ? 'Working' : 'No answer'}</span></li>
					{/each}
				</ul>
				{#if relayed}<p class="soft">Plex is only reachable through its slow relay, so movies will look worse. Tell the person who runs this site.</p>{/if}
				{#if lost?.runs === false}<p class="soft">{lost.name} is probably not running. Tell the person who runs this site.</p>
				{:else if lost}<p class="soft">{lost.name} is running, but this browser can’t reach it. The {lost.name} app may still work.</p>
				{:else if missing.length}<p class="soft">Your browser may not be allowed to look on your network.</p>{/if}
			{/if}
			<div class="from">
				<h3>Test run from</h3>
				<p><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={plex ? SERVER : GLOBE} /></svg><strong>{plex ? 'Plex, directly' : 'This website'}</strong></p>
			</div>
			{#if health}
				<div class="from health" role="status">
					<h3>Plex server</h3>
					<p><svg class={health.healthy ? 'good' : 'bad'} width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={health.healthy ? MARKS.Smooth[0] : MARKS['Won’t play'][0]} /></svg><strong>{health.healthy ? 'Healthy' : 'Not healthy'}</strong></p>
					{#if capacity}<Fuel of={capacity} />{/if}
				</div>
			{/if}
		</section>
		<details class="wide">
			<summary>Nerd stats<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></summary>
			<dl>{#each stats(outcome) as s (s.name)}<div><dt>{s.name}</dt><dd>{s.value}</dd></div>{/each}</dl>
			<p class="soft">{data.demo ? 'The demo makes these numbers up.' : `Measured ${plex ? 'from Plex' : 'through this site'} at ${at}`}</p>
			{#if data.admin && why}<p class="soft">Not from Plex: {WHYS[why]}.</p>{/if}
			{#if health?.why}<p class="soft">Not healthy: {health.why}.</p>{/if}
			{#if facts.length}
				<h3>What this device can play</h3>
				<dl>{#each facts as f (f.name)}<div><dt>{f.name}</dt><dd>{f.value}</dd></div>{/each}</dl>
			{/if}
		</details>
		<div class="acts wide"><button class="btn sec" onclick={start}>Test again</button></div>
	</div>
{/if}

{#if earlier.total && (phase === 'start' || phase === 'done')}
	<section class="mine">
		<h3>Your results</h3>
		<Results first={earlier} from="/settings/test/results" mine />
	</section>
{/if}

<style>
	.hero {
		position: relative;
		overflow: hidden;
		height: 430px;
		margin-inline: calc(var(--side) * -1);
	}
	.hero img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
		object-position: 64% 50%;
	}
	.on {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		gap: 16px;
		padding: 20px var(--side);
		background: linear-gradient(to top, var(--bg) 0%, rgb(17 17 19 / 0.78) 34%, rgb(17 17 19 / 0.3) 62%, transparent 82%);
	}
	.on h2 {
		font-size: 38px;
		line-height: 1.05;
		letter-spacing: -0.03em;
	}
	.on p {
		max-width: 34em;
		font-size: 18px;
		line-height: 1.4;
	}
	.on .left {
		font-size: 16px;
		color: #d4d4d2;
		font-variant-numeric: tabular-nums;
	}
	.on .word {
		font-size: 76px;
		line-height: 0.95;
		font-weight: 700;
		letter-spacing: -0.045em;
	}
	.on .line {
		font-size: 19px;
		font-weight: 500;
		text-wrap: balance;
	}
	.bar {
		position: relative;
		height: 8px;
		border-radius: 8px;
		background: #55555b;
		overflow: hidden;
	}
	.bar span {
		position: absolute;
		inset: 0 auto 0 0;
		background: #a8a8a8;
	}
	.bar .played {
		background: var(--acc);
	}
	.scale {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: 14px;
		line-height: 1.2;
		text-align: center;
		color: var(--soft);
	}
	.scale .on {
		position: static;
		display: block;
		padding: 0;
		background: none;
		font-weight: 700;
		color: var(--ink);
	}
	.scale span {
		display: block;
		height: 8px;
		margin-bottom: 8px;
		border-radius: 8px;
		background: #38383e;
	}
	.notes {
		display: grid;
		gap: 18px;
		margin-top: 22px;
		padding-top: 22px;
		border-top: 1px solid var(--line);
		color: var(--soft);
	}
	.notes p {
		display: flex;
		gap: 14px;
	}
	.notes .who {
		font-size: 15px;
	}
	.notes strong {
		font-weight: 600;
		color: var(--ink);
	}
	.notes svg {
		flex: none;
	}
	.after {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 30px;
		margin-top: 26px;
	}
	h3 {
		margin-bottom: 12px;
		font-size: 20px;
		letter-spacing: -0.02em;
	}
	.after .rows {
		margin-bottom: 12px;
	}
	.from:not(:first-child) {
		margin-top: 28px;
	}
	.from > p {
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 54px;
		padding: 10px 0;
		border-top: 1px solid var(--line);
	}
	.from > p svg {
		flex: none;
		color: var(--acc);
	}
	.from .good {
		color: #8fd3a5;
	}
	.from .bad {
		color: #ff9d8a;
	}
	.short.still {
		min-height: 54px;
	}
	.how {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-weight: 600;
	}
	.bad {
		color: #ff9d8a;
	}
	.tip,
	details {
		border-top: 1px solid var(--line);
	}
	.tip {
		padding: 18px 0 0;
		color: #d4d4d2;
	}
	section > p + .tip {
		margin-top: 16px;
	}
	.tip h3 {
		margin-bottom: 6px;
		font-size: 17px;
		letter-spacing: 0;
		color: var(--ink);
	}
	details {
		border-bottom: 1px solid var(--line);
	}
	summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 58px;
		font-weight: 600;
		list-style: none;
		cursor: pointer;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary svg {
		color: var(--soft);
	}
	details[open] summary svg {
		rotate: 180deg;
	}
	dl {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr));
		gap: 0 36px;
		margin: 0;
	}
	dl div {
		display: flex;
		justify-content: space-between;
		gap: 14px;
		padding: 9px 0;
		border-top: 1px solid var(--line);
		font-size: 15px;
	}
	dt {
		color: var(--soft);
	}
	dd {
		margin: 0;
		font-weight: 600;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	details h3 {
		margin: 8px 0 10px;
		font-size: 17px;
	}
	details p {
		padding: 10px 0 18px;
		font-size: 14px;
	}
	.mine {
		max-width: 700px;
		margin-top: 40px;
	}
	.acts {
		align-items: center;
	}
	@media (min-width: 900px) {
		.hero {
			height: 500px;
			margin: -24px calc(var(--side) * -1) 0 0;
		}
		.on {
			padding: 32px var(--side) 26px 0;
			background: linear-gradient(to top, var(--bg) 0, rgb(17 17 19 / 0.35) 45%, transparent 75%), linear-gradient(to right, var(--bg) 0, rgb(17 17 19 / 0.82) 26%, rgb(17 17 19 / 0.25) 56%, transparent 75%);
		}
		.on > :not(div) {
			max-width: 700px;
		}
		.on h2 {
			max-width: 10em;
			font-size: clamp(44px, 4.4vw, 62px);
			line-height: 1;
		}
		.on .scale {
			width: 100%;
		}
		.notes {
			grid-template-columns: 1fr 1fr;
		}
		.on .word {
			font-size: 112px;
		}
		.on .line {
			font-size: 21px;
		}
		.after {
			grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
			gap: 28px 32px;
		}
		.wide {
			grid-column: 1 / -1;
		}
	}
</style>
