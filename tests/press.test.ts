import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { App, Visitor } from './app.ts';
import { control, KEYS, PEOPLE, PLEX_OWNER, plexSignIn, startStandIns } from './stand-ins.ts';

/**
 * What only shows in a real browser: that pressing a button does what it says, and what the mouse wheel moves.
 * The other tests send forms themselves, so they can't see a button that sends nothing.
 */
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const see = it.skipIf(!CHROME);

let services: Awaited<ReturnType<typeof startStandIns>>;
let app: App;
let browser: Browser;
let owner: Visitor;

const open = async (who: Visitor, path: string, viewport = { width: 1000, height: 600 }): Promise<Page> => {
	const context = await browser.newContext({ viewport });
	await context.addCookies([...who.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const page = await context.newPage();
	page.setDefaultTimeout(20_000);
	await page.goto(app.url + path);
	await page.waitForLoadState('networkidle');
	return page;
};
const answer = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text }).first().waitFor();

beforeAll(async () => {
	if (!CHROME) return;
	services = await startStandIns();
	app = await new App({ PLEX_TV_URL: services.tv, PLEX_APP_URL: services.tv, TMDB_IMAGE_URL: services.seerr }).start({ LOCAL_LOGIN: 'true' });
	const local = new Visitor(app.url);
	await local.post('/auth/local', { code: app.code() });
	await local.post('/manage/sign-in?/save', { issuer: `${services.oidc}/application/o/home/`, clientId: 'home', secret: KEYS.oidc });
	await local.post('/manage?/save', { id: 'plex', url: services.plex, key: KEYS.plex });
	await local.post('/manage?/save', { id: 'seerr', url: services.seerr, key: KEYS.seerr });
	await app.stop();
	await app.start({ OWNER: PEOPLE.admin.email });
	control.person = PEOPLE.admin;
	owner = new Visitor(app.url);
	await owner.go('/auth/login?with=authentik');
	// Only Chrome on Windows scrolls after a wheel click by itself. Here it is turned on, to be sure it stays out of the way.
	browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-blink-features=MiddleClickAutoscroll'] });
}, 60_000);
afterAll(async () => {
	await browser?.close();
	await app?.stop();
	services?.close();
});

see('turns Plex on and off, and says why when it can’t', async () => {
	const page = await open(owner, '/manage/sign-in');
	const plex = page.getByRole('switch', { name: 'Sign in with Plex' });
	const authentik = page.getByRole('switch', { name: 'Sign in with authentik' });
	await authentik.click();
	await page.getByText('This is the only way to sign in').waitFor();
	expect(await page.getByRole('button', { name: 'Turn authentik off' }).count()).toBe(0);

	await plex.click();
	await answer(page, 'People can sign in with Plex now.');
	await authentik.click();
	await page.getByText('You’re signed in with authentik.').waitFor();
	expect(await page.getByRole('link', { name: 'Connect Plex' }).getAttribute('href')).toBe('/settings/account');

	await plex.click();
	await page.getByRole('button', { name: 'Turn Plex off' }).click();
	await answer(page, 'Signing in with Plex is off');
	expect(await plex.getAttribute('aria-checked')).toBe('false');
	expect(await page.getByRole('button', { name: 'Turn Plex off' }).count()).toBe(0);
	await plex.click();
	await answer(page, 'People can sign in with Plex now.');
	expect(await page.getByRole('button', { name: 'Turn Plex off' }).count()).toBe(0);

	// Someone who came in with Plex gets a way out instead of a button that can't work.
	const viewer = new Visitor(app.url);
	plexSignIn.person = PLEX_OWNER;
	await owner.go('/auth/login?with=plex&join');
	await owner.go('/auth/with-plex');
	await viewer.go('/auth/login?with=plex');
	await viewer.go('/auth/with-plex');
	const other = await open(viewer, '/manage/sign-in');
	await other.getByRole('switch', { name: 'Sign in with Plex' }).click();
	await other.getByText('You’re signed in with Plex.').waitFor();
	expect(await other.getByRole('button', { name: 'Turn Plex off' }).count()).toBe(0);
	await other.getByRole('link', { name: 'Sign in with authentik' }).click();
	await other.waitForURL('**/manage/sign-in');
	await other.waitForLoadState('networkidle');
	await other.getByRole('switch', { name: 'Sign in with Plex' }).click();
	await other.getByRole('button', { name: 'Turn Plex off' }).click();
	await answer(other, 'Signing in with Plex is off');

	await page.context().close();
	await other.context().close();
}, 60_000);

see('answers every button in Settings', async () => {
	const page = await open(owner, '/manage?app=plex');
	await page.getByRole('button', { name: 'Test', exact: true }).click();
	await answer(page, /./);
	await page.goto(`${app.url}/manage?app=seerr`);
	await page.waitForLoadState('networkidle');
	await page.getByLabel(/address/i).first().fill('http://127.0.0.1:9');
	await page.getByRole('button', { name: 'Test', exact: true }).click();
	await answer(page, /./);
	await page.goto(`${app.url}/manage/sign-in?edit=authentik`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await answer(page, 'Saved.');
	await page.goto(`${app.url}/manage/appearance`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await answer(page, /./);
	await page.goto(`${app.url}/settings/account`);
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Disconnect Plex' }).click();
	await answer(page, 'no longer connected');
	await page.context().close();
}, 60_000);

see('arranges the Apps page by dragging, and the menu in one list of apps', async () => {
	const names = ['Aa', 'Bb', 'Cc', 'Dd', 'Ee', 'Ff'];
	for (const name of names) await owner.post('/manage/apps?/save', { id: '0', name, url: `https://${name}.example.com`, who: 'everyone', group: name < 'Dd' ? 'One' : 'Two' });
	const page = await open(owner, '/apps?arrange', { width: 1000, height: 700 });
	const shown = () => page.locator('main h2, main strong').allInnerTexts();
	const order = () => page.locator('ol > li').evaluateAll((rows) => rows.map((r) => r.querySelector('input')?.value ?? r.querySelector('.name')!.textContent));
	const drag = async (name: string, onto: string) => {
		const at = async (n: string) => (await page.locator('ol > li').filter({ has: page.locator('.name', { hasText: n }) }).boundingBox())!;
		const [from, to] = [await at(name), await at(onto)];
		await page.mouse.move(from.x + 150, from.y + 20);
		await page.mouse.down();
		await page.mouse.move(from.x + 150, (from.y + to.y) / 2, { steps: 5 });
		await page.mouse.move(from.x + 150, to.y + to.height - 8, { steps: 5 });
		await page.mouse.up();
		await page.waitForTimeout(250);
	};
	expect(await order()).toEqual(['One', 'Aa', 'Bb', 'Cc', 'Two', 'Dd', 'Ee', 'Ff']);
	await drag('Aa', 'Dd');
	expect(await order()).toEqual(['One', 'Bb', 'Cc', 'Two', 'Dd', 'Aa', 'Ee', 'Ff']);
	await page.getByRole('button', { name: 'Move the group Two up' }).click();
	await page.getByRole('button', { name: 'Hide Ee' }).click();
	await page.getByRole('button', { name: 'Add a group' }).click();
	await page.keyboard.type('Three');
	await page.getByRole('button', { name: 'Move the group Three up' }).click();
	await page.getByRole('button', { name: 'Move Ff down' }).click();
	expect(await order()).toEqual(['Two', 'Dd', 'Aa', 'Ee', 'Three', 'Ff', 'One', 'Bb', 'Cc']);
	await page.getByRole('button', { name: 'Remove the group One' }).click();
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.waitForURL('**/apps');
	expect(await shown()).toEqual(['Two', 'Dd', 'Aa', 'Three', 'Ff', 'Bb', 'Cc']);

	await page.goto(`${app.url}/settings/menu`);
	await page.waitForLoadState('networkidle');
	const menu = () => page.locator('nav .mine .name').allTextContents();
	// All of them are in the page, and only the ones that fit can be seen and reached with the keyboard.
	const seen = () => page.locator('nav .mine:visible .name').allInnerTexts();
	const on = () => page.locator('li:has(small) .name').allInnerTexts();
	expect(await menu()).toEqual(['Aa', 'Bb', 'Cc', 'Dd', 'Ff']);
	await page.setViewportSize({ width: 1600, height: 700 });
	await page.waitForTimeout(200);
	expect(await seen()).toEqual(['Aa', 'Bb', 'Cc', 'Dd', 'Ff']);
	await page.setViewportSize({ width: 960, height: 700 });
	await page.waitForTimeout(200);
	const some = await seen();
	expect(some.length).toBeGreaterThan(0);
	expect(some.length).toBeLessThan(5);
	expect(await on()).toEqual(some);
	const ee = page.getByRole('switch', { name: 'Show Ee' });
	expect(await ee.getAttribute('aria-checked')).toBe('false');
	const saved = () => page.waitForResponse((r) => r.request().method() === 'POST');
	await Promise.all([saved(), ee.click()]);
	for (let i = 0; i < 4; i++) await Promise.all([saved(), page.getByRole('button', { name: 'Move Ee up' }).click()]);
	await page.waitForTimeout(300);
	expect(await seen()).toEqual(['Ee', ...some].slice(0, some.length));
	await Promise.all([saved(), page.getByRole('switch', { name: 'Show Aa' }).click()]);
	await page.waitForTimeout(300);
	expect(await menu()).toEqual(['Ee', 'Bb', 'Cc', 'Dd', 'Ff']);
	await page.goto(`${app.url}/apps`);
	expect(await shown()).toEqual(['Two', 'Dd', 'Ee', 'Three', 'Ff', 'Bb', 'Cc']);
	await page.goto(`${app.url}/settings/menu`);
	await page.waitForLoadState('networkidle');
	await page.setViewportSize({ width: 390, height: 844 });
	await page.waitForTimeout(200);
	expect(await seen()).toEqual(['Ee', 'Bb', 'Cc']);
	expect(await on()).toEqual(['Ee', 'Bb', 'Cc']);
	await page.context().close();

	// With a finger, on a phone.
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
	await context.addCookies([...owner.cookies].map(([name, value]) => ({ name, value: encodeURIComponent(value), url: app.url })));
	const phone = await context.newPage();
	await phone.goto(`${app.url}/apps?arrange`);
	await phone.waitForLoadState('networkidle');
	const box = async (n: string) => (await phone.locator('ol > li').filter({ has: phone.locator('.name', { hasText: n }) }).boundingBox())!;
	const [from, to] = [await box('Dd'), await box('Ff')];
	const touch = await context.newCDPSession(phone);
	const point = (y: number) => [{ x: 120, y }];
	await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(from.y + 20) });
	// It has to be held first.
	await phone.waitForTimeout(500);
	for (let i = 1; i <= 10; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(from.y + 20 + ((to.y + to.height - 8 - from.y - 20) * i) / 10) });
	await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
	await phone.waitForTimeout(250);
	expect(await phone.locator('ol > li').evaluateAll((rows) => rows.map((r) => r.querySelector('input')?.value ?? r.querySelector('.name')!.textContent))).toEqual(['Two', 'Aa', 'Ee', 'Three', 'Ff', 'Dd', 'Bb', 'Cc']);
	await context.close();
}, 60_000);

see('scrolls the page and the rows with the mouse wheel', async () => {
	const page = await open(owner, '/');
	const problems: string[] = [];
	page.on('pageerror', (e) => problems.push(String(e)));
	await page.addStyleTag({ content: '#main::after{content:"";display:block;height:1200px}' });
	const now = () => page.evaluate(() => ({ y: Math.round(scrollY), rows: [...document.querySelectorAll('ul.row')].map((r) => Math.round(r.scrollLeft)) }));
	const rest = () => page.waitForTimeout(600);
	const roll = async (times: number, by = 120, after = 600) => {
		for (let i = 0; i < times; i++) {
			await page.mouse.wheel(0, by);
			await page.waitForTimeout(60);
		}
		await page.waitForTimeout(after);
	};
	const top = 450;
	const start = async () => {
		await page.mouse.move(700, 5);
		await page.evaluate((y) => {
			scrollTo({ top: y, behavior: 'instant' });
			for (const r of document.querySelectorAll('ul.row')) r.scrollLeft = 0;
		}, top);
		await rest();
	};
	const point = async (n = 0) => {
		const box = (await page.locator('ul.row').nth(n).boundingBox())!;
		await page.mouse.move(500, box.y + 80, { steps: 4 });
	};

	// Down the whole page over several rows, a finger's length at a time, with a hand that isn't quite still.
	await page.mouse.move(400, 300);
	for (let i = 0; i < 5; i++) {
		await roll(3, 120, 250);
		await page.mouse.move(400 + (i % 2) * 4, 302);
	}
	expect((await now()).rows.every((x) => x === 0)).toBe(true);
	expect((await now()).y).toBeGreaterThan(1500);

	// Pointing at a row and rolling moves that row only, and back.
	await start();
	await point();
	await roll(2);
	expect(await now()).toMatchObject({ y: top, rows: [240, 0, 0, 0, 0] });
	await roll(2, -120);
	expect(await now()).toMatchObject({ y: top, rows: [0, 0, 0, 0, 0] });

	// With the wheel held down the page moves, and letting go opens nothing.
	await page.mouse.down({ button: 'middle' });
	await roll(2);
	await page.mouse.up({ button: 'middle' });
	await rest();
	expect(await now()).toMatchObject({ y: top + 240, rows: [0, 0, 0, 0, 0] });

	// Rolled on a row, clicked and rolled down the page, and then rolled on another row, without a second click.
	const click = (button: 'middle' | 'left') => page.mouse.down({ button }).then(() => page.mouse.up({ button }));
	const paging = () => page.evaluate(() => document.documentElement.classList.contains('paging'));
	await start();
	await point();
	await roll(2);
	await click('middle');
	await roll(2);
	expect(await now()).toMatchObject({ y: top + 240, rows: [240, 0, 0, 0, 0] });
	await point(1);
	await roll(1);
	expect(await now()).toMatchObject({ y: top + 240, rows: [240, 120, 0, 0, 0] });
	expect(await paging()).toBe(false);

	// The same with a mouse that stays where it is: the row that came under it takes the wheel after a rest.
	for (const pressed of [false, true]) {
		await start();
		const box = (await page.locator('ul.row').nth(1).boundingBox())!;
		await page.mouse.move(500, box.y + 80 - 240);
		if (pressed) await click('middle');
		else await page.mouse.move(700, 5);
		await roll(2, 120, 0);
		if (!pressed) await page.mouse.move(500, box.y + 80 - 240);
		await page.waitForTimeout(1800);
		await roll(1);
		expect(await now(), String(pressed)).toMatchObject({ y: top + 240, rows: [0, 120, 0, 0, 0] });
	}

	// A click that nothing follows is over after a few seconds. Another click ends it at once, and opens nothing.
	await start();
	await point();
	await click('middle');
	expect(await paging()).toBe(true);
	await page.waitForTimeout(4300);
	expect(await paging()).toBe(false);
	await click('middle');
	await click('left');
	await rest();
	await roll(1);
	expect(await now()).toMatchObject({ y: top, rows: [120, 0, 0, 0, 0] });
	expect(await page.locator('dialog[open]').count()).toBe(0);

	// Moving the mouse away scrolls to the end of the page, where it is over too.
	await start();
	await page.mouse.move(500, 100);
	await click('middle');
	await page.mouse.move(500, 590, { steps: 3 });
	await page.waitForFunction(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 1);
	await page.waitForTimeout(1800);
	expect(await paging()).toBe(false);

	// Moving the mouse away after a click, or while holding it, scrolls as well.
	for (const hold of [false, true]) {
		await start();
		await page.mouse.move(500, 200);
		await page.mouse.down({ button: 'middle' });
		if (!hold) await page.mouse.up({ button: 'middle' });
		await page.mouse.move(500, 300, { steps: 3 });
		await page.waitForTimeout(400);
		if (hold) await page.mouse.up({ button: 'middle' });
		else await page.keyboard.press('Escape');
		const { y, rows } = await now();
		expect(y).toBeGreaterThan(top + 100);
		expect(rows).toEqual([0, 0, 0, 0, 0]);
		await rest();
		expect((await now()).y - y).toBeLessThan(60);
	}
	expect(page.context().pages()).toHaveLength(1);
	expect(new URL(page.url()).pathname).toBe('/');
	// Other links still open in a new tab.
	const [tab] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('navigation').getByRole('link', { name: 'Activity' }).click({ button: 'middle' })]);
	await tab.close();
	await page.bringToFront();

	// A row that reaches its end holds on for a moment, and then the page goes on, past the other rows.
	await start();
	await point();
	const end = await page.locator('ul.row').first().evaluate((r) => r.scrollWidth - r.clientWidth);
	await roll(Math.ceil(end / 120) + 2);
	expect(await now()).toMatchObject({ y: top, rows: [end, 0, 0, 0, 0] });
	await roll(10);
	expect((await now()).y).toBeGreaterThan(top + 1000);
	expect((await now()).rows).toEqual([end, 0, 0, 0, 0]);

	// Two fingers on a trackpad: small moves that grow. They scroll the page from start to end.
	await start();
	await point();
	const taken = await page.locator('ul.row').first().evaluate((row) =>
		[2, 9, 40].map((y) => {
			const e = new WheelEvent('wheel', { deltaY: y, bubbles: true, cancelable: true });
			Object.defineProperty(e, 'wheelDeltaY', { value: -3 * y });
			return !row.dispatchEvent(e);
		})
	);
	expect(taken).toEqual([false, false, false]);
	expect(problems).toEqual([]);
}, 90_000);

see('suggests titles while typing, with the keys and with the mouse', async () => {
	const page = await open(owner, '/', { width: 1200, height: 800 });
	const asked: string[] = [];
	page.on('request', (r) => r.url().includes('/search/suggest') && !r.url().includes('more') && asked.push(new URL(r.url()).searchParams.get('q')!));
	const box = page.getByRole('combobox');
	const options = page.getByRole('option');
	const at = () => page.locator('[aria-selected=true]').innerText();
	await box.pressSequentially('harb', { delay: 60 });
	await options.first().waitFor();
	// One question for the whole word, and still on Home.
	expect(asked).toEqual(['harb']);
	expect(new URL(page.url()).pathname).toBe('/');
	await page.getByRole('option', { name: 'Harbourmouth' }).waitFor();
	expect(await options.first().innerText()).toMatch(/Amélie & the Harbour[^]*Ready to watch/);
	await box.press('ArrowDown');
	expect(await at()).toContain('Amélie');
	await box.press('ArrowUp');
	expect(await page.locator('[aria-selected=true]').count()).toBe(0);
	await box.press('ArrowUp');
	expect(await at()).toContain('See all results');
	await box.press('Escape');
	expect(await options.count()).toBe(0);
	expect(await box.inputValue()).toBe('harb');
	await box.press('ArrowDown');
	await box.press('ArrowDown');
	await box.press('Enter');
	await page.waitForURL('**/title/108');
	const empty = () => page.waitForFunction(() => document.querySelector<HTMLInputElement>('[role=combobox]')!.value === '');
	await empty();

	// Enter goes to all results, and Back returns to where it started.
	await box.fill('orchrad');
	await page.getByText('Did you mean', { exact: true }).waitFor();
	await box.press('Enter');
	await page.getByRole('heading', { name: 'Did you mean one of these?' }).waitFor();
	expect(await options.count()).toBe(0);
	await page.goBack();
	await page.waitForURL('**/title/108');
	await empty();

	// An answer that comes late doesn't replace a newer one.
	await page.route('**/search/suggest?q=kitchen', async (route) => {
		await new Promise((r) => setTimeout(r, 900));
		await route.continue().catch(() => {});
	});
	await box.fill('kitchen');
	await page.waitForTimeout(400);
	await box.fill('orbit');
	await page.getByRole('option', { name: 'Low Orbit' }).first().waitFor();
	await page.waitForTimeout(800);
	expect(await page.getByRole('option', { name: 'Kitchen' }).count()).toBe(0);
	await page.getByRole('option', { name: 'Low Orbit' }).first().click();
	await page.waitForURL('**/title/109');
	await page.context().close();
}, 40_000);

see('turns a row of Home off and on', async () => {
	const page = await open(owner, '/settings/home');
	await page.getByLabel('Show New movies').uncheck();
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.getByText('Saved.').waitFor();
	await page.goto(app.url + '/');
	expect(await page.getByRole('heading', { name: 'New movies' }).count()).toBe(0);
	await page.goto(app.url + '/settings/home');
	expect(await page.getByLabel('Show New movies').isChecked()).toBe(false);
	await page.getByRole('button', { name: 'Use the default order' }).click();
	await page.getByText('default order again').waitFor();
	expect(await page.getByLabel('Show New movies').isChecked()).toBe(true);
	await page.context().close();
}, 40_000);

see('fades the bar at the top into the page, which can still be pressed there', async () => {
	const page = await open(owner, '/');
	const bar = () => page.evaluate(() => Number(getComputedStyle(document.querySelector('header')!, '::before').opacity));
	expect(await bar()).toBe(0);
	await page.evaluate(() => scrollTo(0, 20));
	await expect.poll(bar).toBeCloseTo(0.5, 1);
	// A poster half under the bar, pressed where it fades out.
	const poster = page.locator('a[href^="/title/"]:has(img)').first();
	await poster.evaluate((e) => scrollBy(0, e.getBoundingClientRect().top - document.querySelector('header')!.getBoundingClientRect().bottom + 30));
	await expect.poll(bar).toBe(1);
	const at = await poster.evaluate((e) => {
		const under = document.elementFromPoint(e.getBoundingClientRect().left + 40, document.querySelector('header')!.getBoundingClientRect().bottom + 8);
		return under?.closest('a')?.getAttribute('href');
	});
	expect(at).toBe(await poster.getAttribute('href'));
	await page.context().close();
});
