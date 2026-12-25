<script lang="ts">
	import Drawer from '#lib/Drawer.svelte';
	import { keep } from '#lib/keep.ts';
	import { picked } from '#lib/picked.svelte.ts';
	import { clock, daysFrom, fromDay, inWords, isDay, MOST, nth, toDay, WEEKDAYS } from '#lib/schedule.ts';
	import Restore from '#lib/Restore.svelte';
	let { data, form } = $props();
	const p = $derived(data.plan);
	const said = $derived(form && 'id' in form ? form : null);
	const open = picked('edit', () => (said?.id === 'plan' && !said.ok ? said : null));
	const restoring = $derived(form && 'restore' in form ? form : null);
	let to = $derived(p?.to ?? 'folder');
	let stopping = $state(false);
	const place = $derived(p?.to === 'folder' ? 'the config folder' : p ? new URL(p.url).host : '');

	// What is picked in the form, to show when that is.
	let every = $derived(data.schedule.every);
	let step = $derived(data.schedule.step);
	const savedDays = $derived(data.schedule.days.join());
	let days = $derived(savedDays.split(',').map(Number));
	let date = $derived(data.schedule.date);
	let time = $derived(data.schedule.time);
	let from = $derived(data.schedule.from);
	const good = $derived(Number.isInteger(step) && step >= 1 && step <= MOST[every] && time && isDay(from) && (every !== 'week' || days.length));
	const coming = $derived.by(() => {
		if (!good) return [];
		const today = toDay(data.now.day);
		return daysFrom({ every, step, days, date, time, from }, today, 4).filter((d) => d > today || time > data.now.time).slice(0, 3)
			.map((d) => new Date(`${fromDay(d)}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC', ...(fromDay(d).slice(0, 4) !== data.now.day.slice(0, 4) && { year: 'numeric' }) }));
	});
</script>

<p class="soft lead">One file with all settings, connections, people, apps and history, locked with a password. With it you can bring this site back, or move it to another server. Movies and shows aren’t in it, they are in {data.server}.</p>

<section class="panel stack">
	<h2>Download a backup</h2>
	<form method="POST" action="/manage/backup/file" class="stack" data-sveltekit-reload>
		<div class="two">
			<label class="field">Password<input name="password" type="password" minlength={data.least} maxlength="500" autocomplete="new-password" required /></label>
			<label class="field">The same again<input name="again" type="password" minlength={data.least} maxlength="500" autocomplete="new-password" required /></label>
		</div>
		<p class="soft">Keep the password somewhere safe, at least {data.least} characters. The file holds the keys to your other apps, and without the password nobody can open it, not even you.</p>
		{#if data.problem && !form}<p class="warn" role="alert">{data.problem}</p>{/if}
		<div><button class="btn pri">Download</button></div>
	</form>
</section>

<section class="panel stack">
	<div class="top">
		<div>
			<h2>Automatic backups</h2>
			<p class="soft">{p ? `Saved to ${place} ${inWords(p)}. ${p.keep === 1 ? 'Only the newest is kept.' : `The newest ${p.keep} are kept.`}` : 'To Nextcloud, another WebDAV folder, or the config folder.'}</p>
		</div>
		<span class={['tag', p && (data.error ? 'warn' : 'good')]}>{!p ? 'Off' : data.error ? 'Failed' : 'On'}</span>
	</div>
	{#if p}
		{#if data.error}<p class="warn" role="status">{data.error} It tries again every hour.</p>{/if}
		<p>{data.last ? `Last one ${data.last}.` : 'None made yet.'}{data.error ? '' : ` The next one is ${data.next}.`}</p>
	{/if}
	{#if said && (said.id === 'now' || said.ok)}<p class={said.ok ? 'good' : 'warn'} role="status">{said.message}</p>{/if}
	{#if stopping && p}
		<form method="POST" action="?/stop" class="stack" {@attach keep}>
			<p>No more backups are made after this. The ones that were made stay where they are.</p>
			<div class="acts"><button class="btn pri">Turn them off</button><button type="button" class="btn sec" onclick={() => (stopping = false)}>Keep them on</button></div>
		</form>
	{:else}
		<form method="POST" action="?/now" class="acts" {@attach keep}>
			<a class={['btn', p ? 'sec' : 'pri']} href={open.link('plan')} data-sveltekit-reset="false" onclick={open.forget}>{p ? 'Change' : 'Set up'}</a>
			{#if p}<button class="btn sec">Back up now</button><button type="button" class="txt" onclick={() => (stopping = true)}>Turn off</button>{/if}
		</form>
	{/if}
</section>

<section class="panel stack">
	<h2>Restore a backup</h2>
	<Restore found={data.found} said={restoring} at="?/" />
</section>

{#if open.id === 'plan'}
	<Drawer title="Automatic backups" about="Where, when and how many" onleave={open.forget}>
		<form method="POST" action="?/plan" class="in" {@attach keep}>
			<div class="part">
				<h3>Where to</h3>
				<label class="field">Place
					<select name="to" bind:value={to}>
						<option value="nextcloud">Nextcloud</option>
						<option value="webdav">Another WebDAV folder</option>
						<option value="folder">The config folder of this app</option>
					</select>
				</label>
				{#if to === 'folder'}
					<p class="soft">They go in <code>backups</code> in the config folder. That is on the same disk as the site itself, so copy them somewhere else too, or let your own backups take that folder along.</p>
				{:else}
					{#if to === 'nextcloud'}
						<label class="field">Address of Nextcloud<input name="nextcloudUrl" type="url" inputmode="url" value={p?.to === 'nextcloud' ? p.url : ''} placeholder="https://cloud.{data.example}" autocomplete="off" required /></label>
					{:else}
						<label class="field">Address of the folder<input name="webdavUrl" type="url" inputmode="url" value={p?.to === 'webdav' ? p.url : ''} placeholder="https://files.{data.example}/dav/backups" autocomplete="off" required /></label>
					{/if}
					<label class="field">Username<input name="user" value={p?.user ?? ''} autocomplete="off" autocapitalize="none" spellcheck="false" required /></label>
					<label class="field">{to === 'nextcloud' ? 'App password' : 'Password'}
						{#if to === 'nextcloud'}<small>In Nextcloud: Settings > Security, at the bottom</small>{/if}
						<input name="davPassword" type="password" placeholder={p?.to === to ? 'Saved. Leave empty to keep it' : ''} autocomplete="new-password" data-1p-ignore data-bwignore />
					</label>
					{#if to === 'nextcloud'}<label class="field">Folder<input name="path" value={p?.path || 'Arrhouse'} autocomplete="off" required /></label>{/if}
				{/if}
			</div>
			<div class="part">
				<h3>When</h3>
				<div class="pair">
					<label class="field">Every<input name="step" type="number" inputmode="numeric" min="1" max={MOST[every]} bind:value={step} required /></label>
					<label class="field"><span class="hide">Days, weeks or months</span>
						<select name="every" bind:value={every}>{#each ['day', 'week', 'month'] as const as unit (unit)}<option value={unit}>{unit}{step === 1 ? '' : 's'}</option>{/each}</select>
					</label>
				</div>
				{#if every === 'week'}
					<fieldset class="week">
						<legend>On</legend>
						{#each WEEKDAYS as name, i (name)}
							<label><input type="checkbox" name="days" value={i + 1} aria-label={name} bind:group={days} /><span aria-hidden="true">{name.slice(0, 2)}</span></label>
						{/each}
					</fieldset>
				{:else if every === 'month'}
					<label class="field">On
						<select name="date" bind:value={date}>{#each { length: 30 } as _, i (i)}<option value={i + 1}>The {nth(i + 1)}</option>{/each}<option value={31}>The last day</option></select>
						{#if date > 28 && date < 31}<small>In a shorter month, it’s the last day</small>{/if}
					</label>
				{/if}
				<div class="two">
					<label class="field">At<input name="time" type="time" bind:value={time} required /></label>
					<label class="field">Starting on<input name="from" type="date" min="2020-01-01" max="2099-12-31" bind:value={from} required /></label>
				</div>
				<div class="soft" aria-live="polite">
					{#if coming.length}<p>Next at {clock(time)}: {coming.join(' · ')}</p>{:else if every === 'week' && !days.length}<p>Pick at least one day.</p>{/if}
					<p>In the time zone of the server, {data.zone}. It’s {clock(data.now.time)} there.</p>
				</div>
				<label class="field">How many to keep<input name="keep" type="number" inputmode="numeric" min="1" max={data.mostKept} value={p?.keep ?? 7} required /><small>Older ones are removed once a new one has arrived</small></label>
			</div>
			<div class="part">
				<div><h3>Password</h3><p class="soft">You need it to restore a backup. Nobody can look it up later, so keep it somewhere safe.</p></div>
				<label class="field">Password<input name="password" type="password" minlength={data.least} maxlength="500" placeholder={p ? 'Saved. Leave empty to keep it' : ''} autocomplete="new-password" required={!p} /></label>
				<label class="field">The same again<input name="again" type="password" maxlength="500" autocomplete="new-password" required={!p} /></label>
			</div>
			<div class="foot">
				{#if open.said?.message}<p class="warn" role="alert">{open.said.message}</p>{/if}
				<div class="acts"><button class="btn pri">Save</button></div>
			</div>
		</form>
	</Drawer>
{/if}

<style>
	.lead {
		max-width: 680px;
	}
	.panel {
		max-width: 680px;
	}
	.two {
		display: grid;
		gap: 16px;
	}
	.pair {
		display: grid;
		grid-template-columns: 110px 1fr;
		align-items: end;
		gap: 12px;
	}
	.hide {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	.week {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 6px;
		margin: 0;
		padding: 0;
		border: 0;
	}
	.week legend {
		margin-bottom: 6px;
		padding: 0;
		font-weight: 600;
	}
	.week label {
		position: relative;
		cursor: pointer;
	}
	.week input {
		position: absolute;
		inset: 0;
		opacity: 0;
		cursor: pointer;
	}
	.week span {
		display: grid;
		place-items: center;
		height: 44px;
		border-radius: 10px;
		background: rgb(255 255 255 / 8%);
		font-weight: 600;
	}
	.week input:checked + span {
		background: var(--acc);
		color: var(--on-acc);
	}
	.week input:focus-visible + span {
		outline: 2px solid var(--acc);
		outline-offset: 2px;
	}
	.top {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: 14px;
	}
	@media (min-width: 600px) {
		.two {
			grid-template-columns: 1fr 1fr;
		}
	}
</style>
