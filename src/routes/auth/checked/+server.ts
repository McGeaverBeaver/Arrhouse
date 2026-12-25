import type { RequestHandler } from './$types';

/** Where the sign-in page's quiet question ends. The page reads the answer from the address. */
export const GET: RequestHandler = () => new Response('', { headers: { 'content-type': 'text/plain' } });
