<script lang="ts">
	let { form }: { form: { ok: boolean; message: string } | null } = $props();
	let shown = $state<{ ok: boolean; message: string } | null>(null);
	$effect(() => {
		shown = form;
		const timer = setTimeout(() => (shown = null), 7000);
		return () => clearTimeout(timer);
	});
</script>

<div role="status">{#if shown?.message}<p class={['toast', !shown.ok && 'bad']}>{shown.message}</p>{/if}</div>

<style>
	.toast {
		position: fixed;
		z-index: 7;
		left: 16px;
		right: 16px;
		bottom: calc(96px + env(safe-area-inset-bottom));
		padding: 16px 18px;
		border-radius: 10px;
		background: var(--ink);
		color: var(--bg);
		font-weight: 600;
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
	}
	.bad {
		border-left: 8px solid #c2410c;
	}
	@media (min-width: 900px) {
		.toast {
			left: 50%;
			right: auto;
			bottom: 32px;
			transform: translateX(-50%);
			max-width: 560px;
		}
	}
</style>
