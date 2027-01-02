import { enhance, type SubmitFunction } from '$app/forms';
import { fromAction, type Attachment } from 'svelte/attachments';

/** Sends a form without reloading the page. */
const send = (clear: boolean): Attachment<HTMLFormElement> =>
	fromAction(enhance, () => ({ submitter }: Parameters<SubmitFunction>[0]) => {
		const button = submitter instanceof HTMLButtonElement ? submitter : null;
		const focused = button !== null && document.activeElement === button;
		if (button) button.disabled = true;
		return async ({ result, update }) => {
			await update({ reset: clear && result.type === 'success' });
			if (button) button.disabled = false;
			// A button that is turned off loses the focus, and a keyboard would start at the top again.
			if (focused && button!.isConnected && document.activeElement === document.body) button!.focus({ preventScroll: true });
		};
	});

/** Leaves what was typed in place. */
export const keep = send(false);
/** Empties the form once it worked, ready for the next one. */
export const clearAfter = send(true);
