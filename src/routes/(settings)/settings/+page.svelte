<script lang="ts">
	let { data } = $props();
</script>

<section>
	<div><span class="soft">Signed in as</span><strong>{data.user?.name}{data.ownerIs?.known ? ' (owner)' : ''}</strong>{#if data.user?.email}<span class="soft">{data.user.email}</span>{/if}</div>
	<form method="POST" action="/auth/logout"><button class="btn sec">Sign out</button></form>
</section>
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
		padding: 18px;
		border-radius: 14px;
		background: var(--card);
		overflow-wrap: anywhere;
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
