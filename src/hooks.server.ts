import { error, redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { building } from '$app/env';
import { localOn, settingUp, settleSetup, takeReady } from '#lib/server/first.ts';
import { accessOf, settleOwner } from '#lib/server/owner.ts';
import { startJobs, someoneIsHere } from '#lib/server/jobs.ts';
import { inActivity, kindsOf, queueOf } from '#lib/rights.ts';
import { DEMO } from '#lib/server/env.ts';
import { oidcOrigins } from '#lib/server/oidc.ts';
import { announceLocalLogin } from '#lib/server/local-login.ts';
import { oidcOn, serverOn } from '#lib/server/server-login.ts';
import { endCutTasks } from '#lib/server/tasks.ts';
import { reaches } from '#lib/server/tester.ts';
import type { SessionUser, SitePart } from '#lib/types.ts';
import { endLocalSessions, readSession } from '#lib/server/sessions.ts';

export const init: ServerInit = () => {
	if (building) return;
	if (!URL.canParse(process.env.ORIGIN ?? '')) {
		console.error('ORIGIN is not set, or isn’t an address. Set it to the exact address people open, such as https://home.example.com, and start again.');
		process.exit(1);
	}
	// One question that nobody waited for shouldn't take the site down for everyone.
	process.on('unhandledRejection', (error) => console.error('Something went wrong in the background:', error instanceof Error ? error.stack : error));
	settleSetup();
	if (!localOn()) endLocalSessions();
	announceLocalLogin();
	settleOwner();
	endCutTasks();
	startJobs();
};

/** The pages about the site itself. Everything else under /manage is for all admins. */
const PART_AT: Record<string, SitePart> = { '/manage': 'connections', '/manage/people': 'people', '/manage/people/libraries': 'people', '/manage/people/roles': 'people', '/manage/changes': 'people', '/manage/apps': 'apps', '/manage/apps/arrange': 'apps', '/manage/sign-in': 'sign-in', '/manage/appearance': 'appearance', '/manage/home': 'appearance', '/manage/appearance/preview': 'appearance', '/manage/appearance/posters': 'appearance', '/manage/test': 'connections', '/manage/test/results': 'connections' };

/** Only a backup is bigger than this. The server itself would take more, so the rest is stopped here, before it is read. */
const BIGGEST = 3_000_000;
const TAKES_BACKUP = ['/manage/backup', '/setup'];

/** Managing titles, for which someone doesn't have to be an admin. Whether it's their kind of title is checked where that is known. */
const LIBRARY = /^\/(library|manage\/title|img\/(library|tvdb))(\/|$)/;

/** Activity shows everyone only what is theirs to do. Its actions check that once more. */
function mayActivity(page: string, user: SessionUser | null, { rights }: App.Locals): boolean {
	const admin = user?.role === 'admin';
	if (page === '/activity') return inActivity(admin, rights);
	if (page === '/activity/tv') return rights.includes('tv');
	if (page === '/activity/analytics') return rights.includes('analytics');
	if (page === '/activity/pick') return queueOf(admin, rights).length > 0;
	return admin;
}

/** The last two want a ticket, which only someone who is signed in gets. */
const OPEN = ['/health', '/logo', '/background', '/manifest.webmanifest', '/offline', '/test/ping', '/test/data'];
const isOpen = (page: string) => page.startsWith('/auth/') || page.startsWith('/app-icon/') || page.startsWith('/wall/') || OPEN.includes(page);

/** Most requests say how big they are. Some proxies leave that out, and then it is counted. */
async function notTooBig(request: Request): Promise<Request> {
	const said = request.headers.get('content-length');
	if (Number(said) > BIGGEST) error(413, 'That is too big.');
	if (said !== null) return request;
	const parts: Uint8Array[] = [];
	let size = 0;
	for await (const part of request.body!) {
		if ((size += part.length) > BIGGEST) error(413, 'That is too big.');
		parts.push(part);
	}
	return new Request(request.url, { method: request.method, headers: request.headers, body: new Uint8Array(Buffer.concat(parts)) });
}

/** For the public demo, where anyone is an admin: no file gets to the app, however its name is written. */
async function withoutFiles(request: Request): Promise<Request> {
	const body = await request.arrayBuffer();
	const { url, method, headers } = request;
	const form = /form/i.test(headers.get('content-type') ?? '');
	const data = form ? await new Request(url, { method, headers, body }).formData().catch(() => null) : new FormData();
	// What can't be read here isn't left to the app either.
	if (!data || [...data.values()].some((v) => v instanceof File && v.size)) error(400, 'The demo doesn’t take files. On your own site this works.');
	return new Request(url, { method, headers, body });
}

export const handle: Handle = async ({ event, resolve }) => {
	const { url, cookies, request } = event;
	const secure = url.protocol === 'https:';
	// The page that will really answer. The address can't be trusted for this: /%6danage opens /manage too.
	const page = event.route.id?.replace(/\/\([^/]+\)/g, '') || url.pathname;
	event.locals.user = url.pathname === '/health' ? null : await readSession(cookies, secure);

	// A page that is only open asks for these by itself.
	if (event.locals.user && !page.startsWith('/streams') && page !== '/tasks') someoneIsHere();
	Object.assign(event.locals, accessOf(event.locals.user));

	if (request.body && !(event.locals.owner && TAKES_BACKUP.includes(page))) Object.assign(event, { request: await notTooBig(request) });

	if (DEMO && request.body) Object.assign(event, { request: await withoutFiles(event.request) });

	if (!event.locals.user && !isOpen(page)) {
		if (request.method !== 'GET' && request.method !== 'HEAD') error(401, 'Please sign in again.');
		if (page.startsWith('/img/')) error(401, 'Please sign in again.');
		const next = encodeURIComponent(url.pathname + url.search);
		redirect(303, oidcOn() || serverOn() ? `/auth/login?next=${next}` : localOn() ? '/auth/local' : '/auth/setup');
	}
	// The first setup is for whoever has the code, and is gone once there is an admin. Its actions are too.
	if (page === '/setup' && !(settingUp() && event.locals.user?.kind === 'local')) {
		if (settingUp()) error(403, 'Only the person who sets up this site can do that.');
		if (request.method !== 'GET' || !takeReady(event.locals.user!.id)) redirect(303, '/');
	}
	// Every page and action for admins passes through here, so these checks cover them all.
	if (page.startsWith('/manage/backup')) {
		if (!event.locals.owner) error(403, 'Only the owner of this site can make and restore backups.');
	} else if (Object.hasOwn(PART_AT, page)) {
		if (!event.locals.manages.includes(PART_AT[page])) error(403, event.locals.user?.role === 'admin' ? 'The owner of this site hasn’t given you this part.' : 'This page is for admins.');
	} else if (page === '/manage/version') {
		if (!event.locals.manages.length) error(403, 'This page is for admins.');
	} else if (LIBRARY.test(page)) {
		if (!kindsOf(event.locals.rights).length) error(403, 'This is for library managers. The owner of this site can make you one.');
	} else if (page === '/tasks') {
		if (event.locals.user?.role !== 'admin' && !kindsOf(event.locals.rights).length) error(403, 'This is for library managers. The owner of this site can make you one.');
	} else if (/^\/activity(\/|$)/.test(page)) {
		if (!mayActivity(page, event.locals.user, event.locals)) error(403, 'This page is for admins.');
	} else if (/^\/manage(\/|$)/.test(page) && event.locals.user?.role !== 'admin') error(403, 'This page is for admins.');
	// Activity used to be under Manage. Older notifications and bookmarks still point there.
	const moved = url.pathname.replace(/^\/manage\/(activity|tv)(?=\/|$)/, (_, was) => (was === 'tv' ? '/activity/tv' : '/activity'));
	if (moved !== url.pathname) redirect(308, moved + url.search);

	const response = await resolve(event);
	// The sign-in page asks authentik in a frame whether someone is signed in there.
	const policy = response.headers.get('content-security-policy');
	if (policy && page === '/auth/choose') response.headers.set('content-security-policy', policy.replace(/frame-src [^;]*/, `frame-src 'self' ${oidcOrigins().join(' ')}`.trim()));
	// Appearance shows this one in a frame.
	if (policy && page === '/manage/appearance/preview') response.headers.set('content-security-policy', policy.replace("frame-ancestors 'none'", "frame-ancestors 'self'"));
	// The streaming test asks the services themselves whether they answer.
	if (policy && page === '/settings/test') {
		const may = (await reaches()).join(' ');
		response.headers.set('content-security-policy', policy.replace(/(connect-src|img-src) 'self'/g, `$& ${may}`.trim()));
	}
	// Tells the app on a phone that an answer comes from here, and not from a server in between.
	response.headers.set('x-home', '1');
	response.headers.set('x-content-type-options', 'nosniff');
	// Someone's own site isn't for search engines. The front page of the public demo leaves this out (demo/front.ts).
	response.headers.set('x-robots-tag', 'noindex');
	response.headers.set('referrer-policy', 'same-origin');
	if (secure) response.headers.set('strict-transport-security', 'max-age=31536000');
	if (!response.headers.has('cache-control')) response.headers.set('cache-control', 'private, no-cache');
	return response;
};
