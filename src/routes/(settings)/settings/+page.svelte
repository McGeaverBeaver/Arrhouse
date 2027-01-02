<script lang="ts">
	import Alerts from '#lib/Alerts.svelte';
	import type { Left } from '#lib/types.ts';
	import { arrived } from '#lib/live.svelte.ts';
	let { data } = $props();
	const counts = arrived(() => data.tally, () => 'tally');
	const t = $derived(counts.value);
	const days = (n: number) => (n === 1 ? 'a day' : `${n} days`);
</script>

<section>
	<div><span class="soft">Signed in as</span><strong>{data.user?.name}{data.ownerIs?.known ? ' (owner)' : ''}</strong>{#if data.user?.email}<span class="soft">{data.user.email}</span>{/if}</div>
	<form method="POST" action="/auth/logout"><button class="btn sec">Sign out</button></form>
</section>
{#snippet left(name: string, one: string, many: string, room: { left: Left | null; sure: Left | null } | null)}
	{#if room}
		<div>
			<span class="soft">{name}</span>
			{#if room.left}<strong>{room.left.left}<small> of {room.left.most}{room.left.days ? ` in ${days(room.left.days)}` : ''}</small></strong>
			{:else}<strong><svg role="img" aria-label="Unlimited" width="38" height="28" viewBox="0 0 38 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M19 12c-3-5-6-7.500-9.500-7.500a7.500 7.500 0 0 0 0 15C13 19.500 16 17 19 12s6-7.500 9.500-7.500a7.500 7.500 0 0 1 0 15C25 19.500 22 17 19 12z" /></svg></strong>{/if}
			{#if room.left && !room.left.left && room.left.next}<span class="soft">More from {room.left.next}</span>
			{:else if room.sure}<span class="soft">{room.sure.left} {room.sure.left === 1 ? one : many} without approval</span>{/if}
		</div>
	{/if}
{/snippet}
{#if t}
	<section class="counts" aria-label="Your requests">
		<div><span class="soft">Requests in total</span><strong>{t.total}</strong></div>
		<div><span class="soft">This month</span><strong>{t.month}</strong></div>
		{@render left('Movies left', 'movie', 'movies', t.movie)}
		{@render left('Seasons left', 'season', 'seasons', t.tv)}
		<a class="btn sec" href="/requests?show=mine">Your requests</a>
	</section>
{/if}
{#if data.alerts.length}<Alerts key={data.pushKey} rows={data.alerts} bells={data.bells} />{/if}
{#if data.ownerIs && !data.ownerIs.known}
	<p class={data.ownerIs.named ? 'warn' : 'soft'}>
		{#if data.ownerIs.named}The container names {data.ownerIs.named} as the owner, but no admin has signed in with that email address yet. Until then every admin can change the site’s settings.
		{:else}Every admin can change the site’s settings. To keep that to one person, set <code>OWNER</code> on the container to that admin’s email address.{/if}
	</p>
{/if}

<style>
	section {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 14px 20px;
		padding: 18px 0;
		border-block: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	.counts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		align-items: start;
		border-top: 0;
	}
	@media (max-width: 899px) {
		.counts {
			grid-template-columns: 1fr 1fr;
		}
		.counts a {
			grid-column: 1 / -1;
			justify-self: start;
		}
	}
	.counts div {
		display: grid;
		gap: 4px;
	}
	.counts strong {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0 6px;
		min-height: 38px;
		font-size: 30px;
	}
	.counts small {
		font-size: 16px;
		font-weight: 400;
		color: var(--soft);
	}
	.counts a {
		align-self: center;
	}
	p {
		margin-top: 18px;
	}
	span,
	strong {
		display: block;
	}
	strong {
		font-size: 19px;
	}
</style>
