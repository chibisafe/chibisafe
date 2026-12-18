import assert from 'node:assert/strict';
import { test } from 'node:test';

// Opt in against tests/fixtures/navigation-backend.mjs and an isolated production frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'saving Site name updates the current tab and homepage through client navigation',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		const siteName = 'change-me';
		try {
			await fetch(`${fixtureURL}/__fixture?siteName=change+me`, { method: 'POST' });
			const context = await browser.newContext();
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			await page.goto(`${baseURL}/dashboard?admin=settings`);
			assert.equal(await page.title(), 'Overview | change me');
			await page.getByRole('textbox', { name: 'Site name' }).fill(siteName);
			await page.getByRole('button', { name: 'Save changes' }).click();
			await page.getByText('Settings saved.').waitFor();
			await page.waitForFunction(name => document.title === `Overview | ${name}`, siteName);
			await page.keyboard.press('Escape');
			const nav = page.getByRole('navigation', { name: 'Dashboard navigation' });
			await nav.getByRole('link', { name: `${siteName} home` }).click();
			await page.getByRole('heading', { name: `${siteName} is a beautiful home for all your files.` }).waitFor();
			assert.equal(await page.title(), `${siteName} | A home for your files`);
			await page.setViewportSize({ width: 375, height: 812 });
			assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
		} finally {
			await browser.close();
		}
	}
);

test(
	'account and administration statistics use distinct routes, data, and permissions',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
			await context.addCookies([
				{ name: 'files.session_token', value: 'fixture', domain: new URL(baseURL).hostname, path: '/' }
			]);
			const page = await context.newPage();
			const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
			const statistics = settings.getByRole('tab', { name: 'Statistics', exact: true });
			const administration = page.getByRole('dialog', { name: 'Administration', exact: true });
			const requests = async () => (await (await fetch(`${fixtureURL}/__fixture`)).json()).requests;
			await fetch(`${fixtureURL}/__fixture?statisticsAllowed=false`, { method: 'POST' });
			await page.goto(`${baseURL}/uploads`);
			await page
				.getByRole('navigation', { name: 'Dashboard navigation' })
				.getByRole('button', { name: 'Settings', exact: true })
				.click();
			await statistics.click();
			await settings.getByText('Total storage', { exact: true }).waitFor();
			await settings.getByRole('progressbar', { name: 'Storage quota used' }).waitFor();
			assert.equal(await settings.getByRole('tab', { name: 'Storage', exact: true }).count(), 0);

			for (const path of ['/account', '/uploads?settings=storage', '/uploads?settings=statistics']) {
				await page.goto(`${baseURL}${path}`);
				await settings.getByRole('tab', { name: 'Statistics', selected: true }).waitFor();
				await settings.getByText('Total storage', { exact: true }).waitFor();
			}

			await page.goto(`${baseURL}/uploads?admin=settings`);
			await administration.waitFor();
			assert.equal(await administration.getByRole('tab', { name: 'Statistics', exact: true }).count(), 0);
			assert.ok((await requests()).some(request => request.path === '/api/v1/statistics'));
			assert.ok((await requests()).every(request => request.path !== '/api/v1/admin/statistics'));

			await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
			for (const path of ['/admin/statistics', '/uploads?admin=statistics']) {
				await page.goto(`${baseURL}${path}`);
				await page.waitForURL('**/uploads?admin=statistics');
				await administration.getByRole('tab', { name: 'Statistics', selected: true }).waitFor();
				await administration.getByText('Total file size', { exact: true }).waitFor();
				await administration
					.getByText('Files across this instance, including anonymous and quarantined uploads.')
					.waitFor();
				assert.equal(await administration.getByRole('progressbar', { name: 'Storage quota used' }).count(), 0);
				assert.equal(await settings.count(), 0);
			}
			assert.ok((await requests()).some(request => request.path === '/api/v1/admin/statistics'));
			assert.ok((await requests()).every(request => request.path !== '/api/v1/statistics'));
			await page.setViewportSize({ width: 390, height: 844 });
			assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
			await page.route('**/api/v1/admin/statistics?*', route =>
				route.fulfill({ status: 403, json: { message: 'Forbidden' } })
			);
			await administration.getByRole('button', { name: 'Refresh', exact: true }).click();
			await administration
				.getByRole('alert')
				.filter({ hasText: 'Manage files permission is required.' })
				.waitFor();
			await administration.getByText('Total file size', { exact: true }).waitFor({ state: 'hidden' });
		} finally {
			await browser.close();
		}
	}
);

test(
	'impersonation banner avoids ordinary-session requests and preserves backup-session recovery',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		const stats = async () => (await (await fetch(`${fixtureURL}/__fixture`)).json()).requests;
		try {
			for (const scenario of [
				{ session: 'fixture', backup: false },
				{ session: 'fixture-impersonated', backup: true },
				{ session: 'fixture-impersonated', backup: false },
				{ session: 'fixture-expired', backup: true }
			]) {
				await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
				const context = await browser.newContext();
				try {
					await context.addCookies(
						[
							{ name: 'files.session_token', value: scenario.session },
							...(scenario.backup ? [{ name: 'files.admin_session_token', value: 'fixture-admin' }] : [])
						].map(cookie => ({ ...cookie, domain: new URL(baseURL).hostname, path: '/', httpOnly: true }))
					);
					const page = await context.newPage();
					await page.clock.install({ time: Date.now() });
					await page.goto(`${baseURL}/dashboard`);
					if (scenario.session === 'fixture-expired') await page.waitForURL('**/auth/login**');
					else
						await page.waitForFunction(
							() => document.querySelector('button[aria-label="Upload files"]')?.disabled === false
						);
					const banner = page.getByLabel('Impersonation session');
					if (scenario.backup) {
						await banner.getByRole('button', { name: 'Return to admin' }).waitFor();
						assert.equal(await banner.getByRole('button', { name: 'Return to admin' }).isEnabled(), true);
						assert.equal((await stats()).filter(r => r.path === '/api/v1/auth/impersonation').length, 1);
					} else {
						if (scenario.session === 'fixture-impersonated') {
							await banner.getByRole('link', { name: 'Sign in to your admin account' }).waitFor();
							assert.equal(
								await banner.getByRole('button', { name: 'Return to admin' }).isEnabled(),
								false
							);
						} else assert.equal(await banner.count(), 0);
						await page.clock.fastForward(61_000);
						await page.evaluate(() => {
							for (const visibilityState of ['hidden', 'visible']) {
								Object.defineProperty(document, 'visibilityState', {
									configurable: true,
									value: visibilityState
								});
								document.dispatchEvent(new Event('visibilitychange'));
							}
							window.dispatchEvent(new Event('offline'));
							window.dispatchEvent(new Event('online'));
						});
						await page.waitForTimeout(150);
						assert.equal((await stats()).filter(r => r.path === '/api/v1/auth/impersonation').length, 0);
						if (scenario.session === 'fixture') {
							const status = page.waitForResponse(response =>
								response.url().endsWith('/api/v1/auth/impersonation')
							);
							await page.goto(`${baseURL}/dashboard?admin=impersonation`);
							assert.equal((await status).status(), 200);
							assert.equal(
								(await stats()).filter(r => r.path === '/api/v1/auth/impersonation').length,
								1
							);
						}
					}
				} finally {
					await context.close();
				}
			}
		} finally {
			await browser.close();
		}
	}
);

test(
	'navigation renders immediately, reuses prefetched data, and handles session expiry',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
			const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
			await context.addCookies([
				{ name: 'files.session_token', value: 'fixture', domain: new URL(baseURL).hostname, path: '/' }
			]);
			const page = await context.newPage();
			const errors = [];
			page.on('pageerror', error => errors.push(error.message));
			await page.goto(baseURL, { waitUntil: 'networkidle' });
			const stats = async () => (await (await fetch(`${fixtureURL}/__fixture`)).json()).requests;
			assert.equal((await stats()).filter(r => r.path === '/api/v1/users/me').length, 1);

			// React Aria link hover must preload, then navigation must join the same request.
			const prefetchStarted = page.waitForRequest(request => request.url().includes('/api/v1/search'), {
				timeout: 3000
			});
			await page.getByRole('link', { name: 'Open your dashboard' }).hover();
			await prefetchStarted;
			const start = performance.now();
			await page.getByRole('link', { name: 'Open your dashboard' }).click();
			await page.getByRole('heading', { name: 'Your library', exact: true }).waitFor();
			assert.ok(performance.now() - start < 1000, 'Destination shell must not wait for the 1400ms file query');
			await page.getByText('56 files · 1 folder · 1 tag', { exact: true }).waitFor();
			assert.equal(
				(await stats()).filter(r => r.path === '/api/v1/search').length,
				1,
				'Prefetch and component must share data'
			);

			await page.locator('nav[aria-label="Dashboard navigation"] a[href="/folders"]').first().click();
			await page.getByRole('searchbox', { name: 'Search folders' }).waitFor();
			await page.getByRole('link', { name: 'Open Weekend projects' }).waitFor();
			const requestsBeforeReturn = (await stats()).length;
			await page.locator('nav[aria-label="Dashboard navigation"] a[href="/dashboard"]').first().click();
			await page.getByRole('heading', { name: 'Your library', exact: true }).waitFor();
			await page.waitForTimeout(150);
			assert.equal(
				(await stats()).length,
				requestsBeforeReturn,
				'Returning to cached overview must not fetch again'
			);
			assert.equal(
				(await stats()).filter(r => r.path === '/api/v1/users/me').length,
				1,
				'Navigation must reuse the verified viewer'
			);

			// A refresh error retains the destination and offers retry, rather than looking empty.
			await page.route('**/api/v1/tags?*', route =>
				route.fulfill({
					status: 503,
					contentType: 'application/json',
					body: JSON.stringify({ message: 'Fixture unavailable' })
				})
			);
			await page.locator('nav[aria-label="Dashboard navigation"] a[href="/tags"]').first().click();
			await page.getByRole('heading', { name: 'Find your files', exact: true }).waitFor();
			await page.getByText('Fixture unavailable', { exact: true }).waitFor();
			await page.unroute('**/api/v1/tags?*');
			await page.getByRole('button', { name: /try again|retry/i }).click();
			await page.getByRole('link', { name: 'Open Inspiration' }).waitFor();

			// A cached viewer never bypasses backend authorization.
			await page.route('**/api/v1/search?*', route =>
				route.fulfill({
					status: 401,
					contentType: 'application/json',
					body: JSON.stringify({ message: 'Unauthorized' })
				})
			);
			await page
				.locator('nav[aria-label="Dashboard navigation"] a[href="/uploads"]')
				.first()
				.evaluate(link => link.click());
			await page.waitForURL('**/auth/login**');
			assert.equal(new URL(page.url()).searchParams.get('redirect_url'), '/uploads');
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
);

test(
	'SSR hydration, mobile back navigation, and cross-tab identity changes keep caches coherent',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
			const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
			await context.addCookies([
				{ name: 'files.session_token', value: 'fixture', domain: new URL(baseURL).hostname, path: '/' }
			]);
			const page = await context.newPage();
			await page.goto(`${baseURL}/dashboard`);
			await page.waitForFunction(
				() => document.querySelector('button[aria-label="Upload files"]')?.disabled === false
			);
			const stats = async () => (await (await fetch(`${fixtureURL}/__fixture`)).json()).requests;
			assert.equal(
				(await stats()).filter(r => r.path === '/api/v1/search').length,
				1,
				'Hydration must not fetch SSR data again'
			);
			await page.goto(baseURL, { waitUntil: 'networkidle' });
			await page.evaluate(() => {
				window.navigationMismatches = [];
				const sample = () => {
					const home = document.querySelector('main h1')?.textContent?.includes('beautiful home');
					const overview = document.querySelector('main h1')?.textContent === 'Your library';
					const sidebar = !!document.querySelector('nav[aria-label="Dashboard navigation"]');
					if ((home && sidebar) || (overview && !sidebar))
						window.navigationMismatches.push({ home, overview, sidebar });
					requestAnimationFrame(sample);
				};
				requestAnimationFrame(sample);
			});
			await page.getByRole('link', { name: 'Open your dashboard' }).click();
			await page.getByRole('heading', { name: 'Your library', exact: true }).waitFor();
			assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
			await page.goBack();
			await page.getByRole('heading', { name: /chibisafe is a beautiful home/ }).waitFor();
			assert.deepEqual(await page.evaluate(() => window.navigationMismatches), []);
			const otherTab = await context.newPage();
			await otherTab.goto(baseURL, { waitUntil: 'networkidle' });
			const requestsBeforeSwitch = (await stats()).filter(r => r.path === '/api/v1/users/me').length;
			const reload = page.waitForEvent('framenavigated', { predicate: frame => frame === page.mainFrame() });
			await otherTab.evaluate(() => localStorage.setItem('chibisafe:identity-changed', String(Date.now())));
			await reload;
			await page.getByRole('heading', { name: /chibisafe is a beautiful home/ }).waitFor();
			assert.equal((await stats()).filter(r => r.path === '/api/v1/users/me').length, requestsBeforeSwitch + 1);
		} finally {
			await browser.close();
		}
	}
);

test(
	'list loaders stay off detail routes and preserve inherited search and history',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			const context = await browser.newContext();
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			for (const [path, detail, endpoint, title] of [
				['/folders', 'collection', 'folders', 'Weekend projects'],
				['/tags', 'collection', 'tags', 'Inspiration'],
				['/admin/bans', 'ban', 'ip-bans', '192.0.2.1 files']
			]) {
				await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
				await page.goto(`${baseURL}${path}/${detail}?page=2`);
				await page.waitForFunction(title => document.title.startsWith(title), title);
				const { requests } = await (await fetch(`${fixtureURL}/__fixture`)).json();
				assert.equal(requests.filter(r => r.path === `/api/v1/${endpoint}`).length, 0);
				if (detail === 'collection') {
					await page.getByLabel('Preview page-2.txt').first().waitFor();
					await page.locator(`nav[aria-label="Dashboard navigation"] a[href="${path}"]`).first().click();
					await page.getByRole('searchbox', { name: `Search ${endpoint}` }).waitFor();
					await page.goBack();
					await page.getByLabel('Preview page-2.txt').first().waitFor();
				}
			}
			await page.goto(`${baseURL}/admin/users?user=person`);
			assert.equal(new URL(page.url()).pathname, '/admin/users/person');
			await page.goto(`${baseURL}/admin/users?section=invites&user=person`);
			await page.getByRole('tab', { name: 'Invites', selected: true }).waitFor();
		} finally {
			await browser.close();
		}
	}
);

test(
	'creating a role refreshes the visible list once and rechecks identity',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
			const context = await browser.newContext();
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			let reads = 0;
			await page.route('**/api/v1/roles', route => {
				const results =
					++reads === 1 ? [] : [{ name: 'Editors', uuid: 'role', permissions: {}, storageQuota: 0 }];
				return route.fulfill({ json: { count: results.length, results } });
			});
			await page.goto(`${baseURL}/uploads?admin=roles`);
			await page.locator('ul[aria-label="Roles"]').waitFor({ state: 'attached' });
			await page.getByRole('button', { name: 'New role', exact: true }).press('Enter');
			const dialog = page.getByRole('dialog').filter({ has: page.locator('input[name=name]') });
			await dialog.locator('input[name=name]').fill('Editors');
			await dialog.getByRole('button', { name: 'Create role' }).click();
			await dialog.waitFor({ state: 'hidden' });
			await page.getByText('Editors', { exact: true }).waitFor();
			const { requests } = await (await fetch(`${fixtureURL}/__fixture`)).json();
			assert.ok(requests.some(r => r.path === '/api/v1/roles' && r.method === 'POST'));
			assert.ok(requests.filter(r => r.path === '/api/v1/users/me').length >= 2);
			assert.equal(reads, 2);
		} finally {
			await browser.close();
		}
	}
);

test(
	'sidebar logo cycles through every cover on hover and keyboard focus without consecutive repeats',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			const context = await browser.newContext({ reducedMotion: 'reduce' });
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			await page.goto(`${baseURL}/dashboard`);
			await page.waitForFunction(
				() => document.querySelector('button[aria-label="Upload files"]')?.disabled === false
			);
			const nav = page.getByRole('navigation', { name: 'Dashboard navigation' });
			const logo = nav.getByRole('link', { name: / home$/ });
			const overview = nav.getByRole('link', { name: 'Overview' });
			let previous;
			const cover = logo.locator('.logo-print');
			let loadingOpacity;
			// Sample before paint, while a stale :hover match could reveal the outgoing print.
			await logo.evaluate(link => {
				link.addEventListener('pointerleave', () => {
					const outgoing = link.querySelector('.logo-print');
					link.addEventListener(
						'pointerenter',
						() => {
							requestAnimationFrame(() => {
								if (outgoing?.isConnected && Number(getComputedStyle(outgoing).opacity) > 0) {
									link.dataset.stalePrint = 'true';
								}
							});
						},
						{ once: true }
					);
				});
			});

			for (const trigger of ['hover', 'focus']) {
				const seen = new Set();
				for (let i = 0; i < 4; i++) {
					if (trigger === 'hover' && i === 1) {
						// Keep the second request pending until we inspect the loading state.
						await page.route(
							/\/(Rem|Aqua|Shinobu|Asuka)[.-]/,
							async route => {
								loadingOpacity = await cover.evaluate(el => getComputedStyle(el).opacity);
								await route.continue();
							},
							{ times: 1 }
						);
					}
					if (trigger === 'hover') await logo.hover();
					else {
						await overview.focus();
						await page.keyboard.press('Shift+Tab');
					}
					await logo.locator('.logo-print[data-ready="true"]').waitFor();
					const src = await cover.locator('img').evaluate(async image => {
						await image.decode();
						return getComputedStyle(image.parentElement).opacity === '1' && image.currentSrc;
					});
					assert.ok(src);
					assert.notEqual(src, previous);
					seen.add(src);
					previous = src;
					await page.mouse.move(0, 0);
				}
				assert.equal(seen.size, 4);
			}
			assert.equal(loadingOpacity, '0');
			assert.equal(await logo.getAttribute('data-stale-print'), null);
		} finally {
			await browser.close();
		}
	}
);

test(
	'homepage logo reveals responsive prints without shifting the page or decorating the header',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			for (const deviceScaleFactor of [1, 2]) {
				const page = await browser.newPage({ reducedMotion: 'reduce', deviceScaleFactor });
				const requests = [];
				page.on('request', request => {
					if (request.resourceType() === 'image' && /-(medium|large)[.-]/.test(request.url()))
						requests.push(request.url());
				});
				await page.goto(baseURL);
				const logo = page.locator('main .hero-logo svg');
				await page.locator('header a[href="/"]').first().hover();
				assert.equal(await page.locator('.logo-print').count(), 0);
				let previous;
				for (const width of [1440, 1024, 390, 320]) {
					await page.setViewportSize({ width, height: 900 });
					await page.mouse.move(0, 0);
					const before = await logo.boundingBox();
					await logo.hover();
					const print = page.locator('main .logo-print[data-ready="true"] img');
					const src = await print.evaluate(image => image.currentSrc);
					assert.match(src, deviceScaleFactor === 1 ? /-medium[.-]/ : /-large[.-]/);
					assert.notEqual(src, previous);
					previous = src;
					assert.deepEqual(await logo.boundingBox(), before);
					assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
				}
				assert.equal(requests.length, 4);
				await page.close();
			}
		} finally {
			await browser.close();
		}
	}
);
