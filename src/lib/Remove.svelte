<script lang="ts">
	/** Asks once more before it removes anything: the first press only changes the button. */
	let { title, what = 'Remove', ask = what, value = 'remove', words = false, press }: { title: string; what?: string; /** What the button says when it asks once more. */ ask?: string; value?: string; /** Shows the word instead of a cross. */ words?: boolean; /** For outside a form. */ press?: () => void } = $props();
	let sure = $state(false);
</script>

<button
	class={['btn sec', !sure && !words && 'icon']} name="do" {value} aria-label={sure ? `Yes, ${ask.toLowerCase()}: ${title}` : `${what} ${title}`}
	onclick={(e) => {
		if (sure) return press?.();
		e.preventDefault();
		sure = true;
	}}
	onblur={() => (sure = false)}
>
	{#if sure}{ask}?{:else if words}{what}{:else}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" /></svg>{/if}
</button>
