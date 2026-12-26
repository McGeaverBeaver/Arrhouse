import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';

let app: App;
let admin: Visitor;
const text = async (path: string) => (await admin.go(path)).html.replace(/<script[\s\S]*?<\/script>|<!--.*?-->/g, '');
const count = (html: string, part: string) => html.split(part).length - 1;

beforeAll(async () => {
	app = await new App({ TZ: 'UTC' }).start({ LOCAL_LOGIN: 'true' });
	admin = new Visitor(app.url);
	await admin.post('/auth/local', { code: app.code() });
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	db.exec('DELETE FROM audit');
	const add = (days: number, who: string, action: string) => db.prepare('INSERT INTO audit (at, who, action) VALUES (?, ?, ?)').run(new Date().setUTCHours(12, 0, 0, 0) - days * 864e5, who, action);
	for (let i = 1; i <= 120; i++) add(9, 'Dana', `Number ${i}.`);
	add(1, 'Alex', 'Approved the request for Dr. Who: The Movie by Dana');
	for (let i = 0; i < 3; i++) add(1, 'Alex', 'Saved the X connection');
	add(1, 'Robin', 'Saved the X connection');
	add(0, 'Alex', 'Saved the X connection');
	add(0, 'Alex', '100% sure_thing');
	db.close();
});
afterAll(() => app.stop());

it('puts repeats together, but never across people or days', async () => {
	const html = await text('/manage/changes');
	expect(html).toMatch(/Today[^]*Yesterday/);
	expect(count(html, 'Saved the X connection')).toBe(3);
	expect(html).toContain('3 times');
	expect(html.match(/12:00:00/g)).toHaveLength(3);
	expect(html).toContain('Approved the request for Dr. Who: The Movie by Dana');
});

it('shows every change there is, page by page', async () => {
	const seen: string[] = [];
	let path = '/manage/changes';
	for (let i = 0; i < 5; i++) {
		const html = await text(path);
		seen.push(...[...html.matchAll(/Number (\d+)\./g)].map((m) => m[1]));
		const next = html.match(/href="(\?before=\d+)"[^>]*>Older/)?.[1];
		if (!next) break;
		path = `/manage/changes${next}`;
	}
	expect(seen.map(Number)).toEqual(Array.from({ length: 120 }, (_, i) => 120 - i));
});

it('finds changes by person and by word', async () => {
	expect(await text('/manage/changes?q=robin')).toContain('1 change with');
	expect(await text('/manage/changes?q=dana')).toContain('121 changes with');
	// These mean something to the database, and only themselves to a person.
	expect(await text('/manage/changes?q=0%25+sure_')).toContain('1 change with');
	expect(await text('/manage/changes?q=%25%25')).toContain('Nothing fits that.');
});

it('knows what each change is about, whatever the names in it', async () => {
	const about = {
		Requests: ['Approved the request for Added the app by Dana', 'Got 2 seasons approved automatically', 'Fixed the problem Dana reported with Signal'],
		Library: ['Added The App to Radarr, in HD', 'Took Changed the appearance out of Radarr and kept its files', 'Set Harbour News on Channel 5 to record', 'Stopped Signal for Robin'],
		People: ['Signed in with Plex for the first time', 'Invited kim@example.com to Plex, with Movies', 'Library is no longer a library manager', 'Made Kim an admin when signing in with Plex', 'Made Kim a library manager', 'Let Kim manage App list', 'Set Kim to match Seerr by email', 'Changed what everyone may do. Movies: 2 a week', 'Kim is the owner now'],
		Apps: ['Removed the app Photos', 'Arranged the Apps page people start with'],
		Connections: ['Saved the Seerr connection', 'Took Photos out of the streaming test', 'Turned the streaming test off', 'Connected Plex by signing in'],
		Settings: ['Changed the appearance', 'Turned signing in with Plex on', 'Turned on looking for updates', 'Turned automatic backups off', 'Changed the default order of Home: New movies', 'Downloaded a backup']
	};
	const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	db.exec('DELETE FROM audit');
	for (const action of Object.values(about).flat()) db.prepare('INSERT INTO audit (at, who, action) VALUES (?, ?, ?)').run(Date.now(), 'Alex', action);
	db.close();
	for (const [kind, actions] of Object.entries(about)) {
		const html = await text(`/manage/changes?kind=${kind}`);
		for (const [of, all] of Object.entries(about)) for (const action of all) expect(html.includes(`<p>${action}`) || html.includes(`>${action.replace(/(\.|:) .*/, '')}<`), `${action} under ${kind}`).toBe(of === kind);
		expect(count(html, '<li')).toBeGreaterThanOrEqual(actions.length);
	}
	expect(await text('/manage/changes?kind=People&q=seerr')).toContain('1 change with');
	expect(await text('/manage/changes?kind=nonsense')).toContain('Saved the Seerr connection');
});
