import { json } from '@sveltejs/kit';
import { results } from '#lib/server/tester.ts';
import type { RequestHandler } from './$types';

/** Another page of the latest results. hooks.server.ts lets the same people in here as on the page itself. */
export const GET: RequestHandler = ({ url }) => json(results(Number(url.searchParams.get('show')), Number(url.searchParams.get('page'))));
