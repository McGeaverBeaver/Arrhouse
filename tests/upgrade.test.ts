import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { App } from './app.ts';

const app = new App({});
afterAll(() => app.stop());

it('clears what Mealie left behind, and nothing else', async () => {
	await app.start();
	await app.stop();
	const open = () => new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	let db = open();
	db.exec("ALTER TABLE users ADD COLUMN mealie_household TEXT NOT NULL DEFAULT ''");
	db.exec("INSERT INTO users (id, name, email, role, last_seen, mealie_household, home_order) VALUES ('u1', 'Sam', 'sam@example.com', 'family', 1, 'h1', 'dinner,week,movies')");
	db.exec("INSERT INTO settings (name, value) VALUES ('url:mealie', 'http://mealie'), ('app:mealie', '3'), ('secret:mealie', 'sealed'), ('url:opendvr', 'http://dvr'), ('secret:opendvr', 'sealed')");
	db.close();
	await app.start();
	db = open();
	expect(db.prepare("SELECT name FROM settings WHERE name LIKE '%:mealie' OR name LIKE '%:opendvr' ORDER BY name").all().map((s) => s.name)).toEqual(['secret:opendvr', 'url:opendvr']);
	expect(db.prepare("SELECT name FROM pragma_table_info('users') WHERE name = 'mealie_household'").get()).toBeUndefined();
	expect(db.prepare('SELECT name, home_order FROM users').all()).toMatchObject([{ name: 'Sam', home_order: 'dinner,week,movies' }]);
	db.close();
});

it('puts everyone’s menu first in their one list of apps, and brings hidden apps back', async () => {
	await app.stop();
	const open = () => new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	let db = open();
	db.exec("ALTER TABLE tiles DROP COLUMN menu_position; ALTER TABLE users DROP COLUMN app_groups; ALTER TABLE users DROP COLUMN app_order; DROP TABLE put_away; DELETE FROM settings WHERE name = 'old_hidden_cleared'");
	db.exec("INSERT INTO tiles (id, name, url, grp, in_menu, position) VALUES (1, 'Photos', 'https://p', 'Family', 1, 2), (2, 'Radar', 'https://r', '', 0, 1), (3, 'Print', 'https://d', '', 1, 3)");
	db.exec("INSERT INTO choices (user_id, tile_id, choice, at) VALUES ('u1', 2, 'menu', 5), ('u1', 3, 'hidden', 6)");
	db.close();
	for (let i = 0; i < 2; i++) {
		await app.start();
		await app.stop();
		db = open();
		expect(db.prepare('SELECT tile_id, choice FROM choices ORDER BY tile_id').all()).toMatchObject([{ tile_id: 2, choice: 'menu' }, { tile_id: 3, choice: 'out' }]);
		expect(db.prepare('SELECT user_id, tile_id FROM put_away').all()).toEqual([]);
		expect(db.prepare('SELECT id, grp, in_menu, menu_position AS at FROM tiles ORDER BY at').all()).toMatchObject([{ id: 1, grp: 'Family', in_menu: 1, at: 1 }, { id: 3, at: 2 }, { id: 2, grp: '', at: 3 }]);
		expect(db.prepare("SELECT app_order FROM users WHERE id = 'u1'").get()).toEqual({ app_order: '[2,1,3]' });
		db.close();
	}
	await app.start();
});

it('brings back what the old button hid, once, and leaves what someone put away since', async () => {
	await app.stop();
	const open = () => new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	let db = open();
	db.exec("DELETE FROM settings WHERE name = 'old_hidden_cleared'");
	db.exec("INSERT INTO users (id, name, email, role, last_seen, app_groups) VALUES ('u2', 'Dana', 'dana@example.com', 'family', 1, '[{\"name\":\"\",\"ids\":[1,2,3]}]')");
	db.exec("INSERT INTO choices (user_id, tile_id, choice, at) VALUES ('u2', 3, 'out', 6)");
	db.exec("INSERT INTO put_away (user_id, tile_id) VALUES ('u1', 1), ('u1', 3), ('u2', 2), ('u2', 3)");
	db.close();
	const away = async () => {
		await app.start();
		await app.stop();
		db = open();
		const rows = db.prepare('SELECT user_id, tile_id FROM put_away').all().map((r) => `${r.user_id} ${r.tile_id}`);
		db.exec("INSERT OR IGNORE INTO put_away (user_id, tile_id) VALUES ('u1', 3)");
		db.close();
		return rows;
	};
	expect(await away()).toEqual(['u2 2']);
	// From now on, hiding is up to them.
	expect(await away()).toEqual(['u2 2', 'u1 3']);
	await app.start();
});

it('turns the genres on once in every order that was saved before, and keeps them off for whoever turns them off after', async () => {
	await app.stop();
	const open = () => new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
	const orders = () => {
		const db = open();
		const all = [...db.prepare("SELECT home_order AS o FROM users WHERE id IN ('u1', 'u2') ORDER BY id").all(), db.prepare("SELECT value AS o FROM settings WHERE name = 'home_order'").get()!].map((r) => r.o);
		db.close();
		return all;
	};
	const set = (sql: string) => {
		const db = open();
		db.exec(sql);
		db.close();
	};
	set("DELETE FROM settings WHERE name = 'genres_shown'; UPDATE users SET home_order = 'week,-genres,-fav2.mt,movies' WHERE id = 'u1'; UPDATE users SET home_order = '' WHERE id = 'u2'; INSERT INTO settings (name, value) VALUES ('home_order', 'movies,-week,-genres')");
	await app.start();
	await app.stop();
	expect(orders()).toEqual(['week,genres,-fav2.mt,movies', '', 'movies,-week,genres']);
	set("UPDATE users SET home_order = 'week,-genres' WHERE id = 'u1'");
	await app.start();
	await app.stop();
	expect(orders()[0]).toBe('week,-genres');
	await app.start();
});
