import { json } from '@sveltejs/kit';
import { results } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

/** Another page of someone's own results. */
export const GET: RequestHandler = ({ url, locals }) => json(results(Number(url.searchParams.get('show')), Number(url.searchParams.get('page')), locals.user!.id));
