import type { Attachment } from 'svelte/attachments';

/** Tells when a picture doesn't load, also when that was before the page's scripts ran. An `onerror` in the page itself isn't allowed here. */
export const failed = (tell: () => void): Attachment<HTMLImageElement> => (img) => {
	if (img.complete && !img.naturalWidth) tell();
	img.addEventListener('error', tell);
	return () => img.removeEventListener('error', tell);
};
