import { enhance, type SubmitFunction } from '$app/forms';
import { fromAction, type Attachment } from 'svelte/attachments';

/** Sends a form without reloading the page. */
const send = (clear: boolean): Attachment<HTMLFormElement> =>
	fromAction(enhance, () => ({ submitter }: Parameters<SubmitFunction>[0]) => {
		const button = submitter instanceof HTMLButtonElement ? submitter : null;
		if (button) button.disabled = true;
		return async ({ result, update }) => {
			await update({ reset: clear && result.type === 'success' });
			if (button) button.disabled = false;
		};
	});

/** Leaves what was typed in place. */
export const keep = send(false);
/** Empties the form once it worked, ready for the next one. */
export const clearAfter = send(true);
