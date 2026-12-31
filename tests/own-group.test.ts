import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, plexSignIn, startStandIns } from './stand-ins.ts';

/**
 * Someone who may manage Sign-in, but isn't an admin, gives their own authentik group a better role. With authentik that
 * is refused. Signed in with Plex, that session knows no groups, so there it has to be refused as well.
 */
it('doesn’t let somebody who came in with Plex give their own authentik group a role', async () => {
	const s = await startStandIns();
	const app = await new App({ PLEX_TV_URL: s.tv, PLEX_APP_URL: s.tv }).start({ LOCAL_LOGIN: 'true', OWNER: PEOPLE.admin.email });
	try {
		const boss = new Visitor(app.url);
		await boss.post('/auth/local', { code: app.code() });
		await boss.post('/manage?/save', { id: 'plex', url: s.plex, key: KEYS.plex });
		await boss.post('/manage/sign-in?/save', { issuer: `${s.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-viewer': 'arrhouse-users', 'groups-family': 'arrhouse-family', 'groups-admin': 'arrhouse-admins' });
		await boss.post('/manage/sign-in?/ways', { way: 'server', on: '1' });
		const authentik = async (person: typeof control.person) => {
			control.person = person;
			const v = new Visitor(app.url);
			await v.go('/auth/login?with=authentik');
			return v;
		};
		const plex = async (v: Visitor, more = '') => {
			plexSignIn.person = { id: 5, name: 'dana', email: 'dana@example.com' };
			await v.go(`/auth/login?with=plex${more}`);
			await v.go('/auth/with-plex');
			return v;
		};
		const max = { sub: 'u-max', name: 'Max', email: 'max@example.com', groups: ['arrhouse-users', 'pals'] };
		const owner = await authentik(PEOPLE.admin);
		const v = await authentik(max);
		await owner.post('/manage/people', { id: 'u-max', giving: '1', part: ['sign-in'] });
		const mine = { 'groups-family': 'arrhouse-family, pals' };
		expect((await v.post('/manage/sign-in?/save', mine)).status).toBe(400);
		await plex(v, '&join&next=/settings/account');
		const answer = await (await plex(new Visitor(app.url))).post('/manage/sign-in?/save', mine);
		await authentik(max);
		const db = new DatabaseSync(join(app.config, 'home.db'), { timeout: 5000 });
		const { role } = db.prepare("SELECT role FROM users WHERE id = 'u-max'").get() as { role: string };
		db.close();
		expect({ status: answer.status, role }).toEqual({ status: 400, role: 'viewer' });
	} finally {
		await app.stop();
		s.close();
	}
}, 60_000);
