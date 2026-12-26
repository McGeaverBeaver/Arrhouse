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
