import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, resetWork, startStandIns, work } from './stand-ins.ts';

/** An alert is gone once somebody did something about it, for everyone, and comes back when that didn't work. */
let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let one: Visitor;
let other: Visitor;
const SHOW = 'Tin Whistle, season 1, episodes 1 to 2';
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Everything here waits a hundred times shorter than in real life, so this is 100 seconds. */
const LONG = 1000;

async function admin() {
	control.person = PEOPLE.admin;
	const v = new Visitor(app.url);
	await v.go('/auth/login?with=authentik');
	return v;
}
const connect = (id: 'sonarr' | 'radarr' | 'sabnzbd') => one.post('/manage?/save', { id, url: services[id], key: KEYS[id] });
const press = (id: string, what: string, v = one) => v.post('/activity?/fix', { id, do: what });
const alerts = async (v = one) => ((await v.go('/activity')).html.split('Needs attention</h2>')[1] ?? '').split('</section>')[0];
const count = async (v = one) => (JSON.parse((await v.go('/streams')).html) as { attention: number }).attention;

beforeAll(async () => {
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, OWNER: 'alex@example.com' }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc, 'groups-admin': 'arrhouse-admins' });
	[one, other] = [await admin(), await admin()];
	await connect('radarr');
	await connect('sabnzbd');
}, 60_000);
afterAll(async () => {
	Object.assign(control.down, { sonarr: false });
	resetWork();
	await app.stop();
	services.close();
});
beforeEach(async () => {
	resetWork();
	work.parsed = true;
	control.down.sonarr = false;
	// Saving a connection also forgets what was pressed.
	await connect('sonarr');
	expect(await alerts()).toContain(SHOW);
});

it('leaves an import out for everyone while it runs, however long that takes', async () => {
	const before = await count();
	work.how = { status: 'started' };
	expect((await press('sonarr-5', 'import')).html).toContain(`${SHOW} is being imported into the library.`);
	expect(await count(other)).toBe(before - 1);
	for (let i = 0; i < 4; i++) {
		expect(await alerts()).not.toContain(SHOW);
		expect(await alerts(other)).not.toContain(SHOW);
		await wait(LONG / 2);
	}
	// Somebody whose page is older can't start it twice.
	const again = await press('sonarr-5', 'import', other);
	expect([again.status, again.html]).toEqual([400, expect.stringContaining('It’s already being imported.')]);
	expect((await press('sonarr-5', 'remove', other)).status).toBe(400);
	expect(work.commands).toHaveLength(1);
	// It ends, and Sonarr takes it off its list a moment later.
	work.how = { status: 'completed' };
	await wait(LONG * 0.7);
	expect(await alerts()).not.toContain(SHOW);
	work.rows.sonarr = work.rows.sonarr.filter((r) => r.id > 6);
	await wait(LONG);
	expect(await alerts()).not.toContain(SHOW);
	expect(await count()).toBe(before - 1);
}, 20_000);

it('comes back with the reason when the import fails, and can be tried again', async () => {
	work.how = { status: 'started' };
	const before = await count();
	await press('sonarr-5', 'import');
	expect(await alerts()).not.toContain(SHOW);
	work.how = { status: 'failed', message: 'Failed', exception: 'System.IO.IOException: No space left on device : /data/tv\n   at System.IO.File.Copy()' };
	await expect.poll(() => alerts(other), { timeout: 5000 }).toContain('The import didn’t finish. Sonarr said: No space left on device : /data/tv.');
	expect(await alerts()).not.toContain('System.IO');
	expect(await count()).toBe(before);
	const asked = work.checked;
	for (let i = 0; i < 5; i++) await alerts();
	expect(work.checked).toBe(asked);
	work.how = { status: 'started' };
	await press('sonarr-5', 'import');
	expect(work.commands).toHaveLength(2);
	expect(await alerts()).not.toContain('didn’t finish');
});

it('comes back when Sonarr says it is done, or doesn’t know, and the download still waits', async () => {
	for (const how of [{ status: 'completed' }, null]) {
		work.how = how;
		await press('sonarr-5', 'import');
		await wait(LONG / 5);
		expect(await alerts()).not.toContain(SHOW);
		await expect.poll(() => alerts(), { timeout: 5000 }).toContain('Sonarr tried it, but the download is still waiting there.');
	}
});

it('comes back when the answer is odd, or the import hangs', async () => {
	work.how = { status: 'failed', message: 7, exception: null };
	await press('sonarr-5', 'import');
	await expect.poll(() => alerts(), { timeout: 5000 }).toContain('The import didn’t finish. Sonarr didn’t say why.');
	work.how = { status: 'started' };
	await press('sonarr-5', 'import');
	expect(await alerts()).not.toContain(SHOW);
	// Three hours, a hundred times faster.
	await wait(109_000);
	await expect.poll(() => alerts(), { timeout: 5000 }).toContain('It may be stuck.');
	expect((await press('sonarr-5', 'remove')).status).toBe(200);
}, 130_000);

it('stays when the press itself fails, and says why', async () => {
	const before = await count();
	work.refuses = true;
	const said = await press('sonarr-5', 'import');
	expect(said.status).toBe(400);
	expect(said.html).toContain('It answered with an error (500).');
	expect(await count()).toBe(before);
	expect(await alerts()).toContain(SHOW);
	work.refuses = work.parsed = false;
	work.rows.sonarr = work.rows.sonarr.map((r) => (r.id === 6 ? { ...r, id: 9 } : r));
	expect((await press('sonarr-5', 'import')).html).toContain('It isn’t clear which episode this is.');
	expect(await alerts()).toContain(SHOW);
});

it('does the same for getting another release and for deleting', async () => {
	for (const [what, words] of [['again', 'so getting another release may not have worked.'], ['remove', 'so deleting it may not have worked.']]) {
		work.sticks = true;
		await press('sonarr-5', what);
		expect(await alerts(other)).not.toContain(SHOW);
		await expect.poll(() => alerts(other), { timeout: 5000 }).toContain(`Sonarr still lists this download, ${words}`);
	}
	work.sticks = false;
	await press('sonarr-5', 'remove');
	expect(await alerts()).not.toContain(SHOW);
	await wait(LONG * 1.2);
	expect(await alerts()).not.toContain(SHOW);
});

it('keeps quiet while Sonarr doesn’t answer, and goes on after that', async () => {
	work.how = { status: 'started' };
	await press('sonarr-5', 'import');
	control.down.sonarr = true;
	await wait(LONG);
	expect((await one.go('/activity')).html).toContain('Sonarr can’t be read.');
	control.down.sonarr = false;
	work.how = { status: 'aborted' };
	await expect.poll(() => alerts(), { timeout: 8000 }).toContain('The import didn’t finish. Sonarr didn’t say why.');
});
