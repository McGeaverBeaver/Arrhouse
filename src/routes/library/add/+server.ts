import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/** Adding had a page of its own once. Now the Library's own search does it. */
export const GET: RequestHandler = ({ url }) => redirect(303, `/library${url.search}`);
