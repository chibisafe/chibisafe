import assert from 'node:assert/strict';
import { test } from 'node:test';

const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'library palette keeps preview and keyboard navigation independent of the current gallery',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 45000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			await fetch(`${fixtureURL}/__fixture?count=100`, { method: 'POST' });
			const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			page.setDefaultTimeout(6000);
			const errors = [];
			page.on('pageerror', e => errors.push(e.message));
			// Keep the server-rendered dashboard visible before React attaches its handlers.
			const scripts = Promise.withResolvers();
			await page.route('**/*.js', async route => {
				await scripts.promise;
				await route.continue();
			});
			const ready = page.goto(`${baseURL}/uploads?page=2`);
			const sidebarSearch = page
				.getByRole('navigation', { name: 'Dashboard navigation' })
				.getByRole('button', { name: 'Search', exact: true });
			await sidebarSearch.waitFor();
			await page.keyboard.press('Control+k');
			scripts.resolve();
			await ready;

			const trigger = page.getByRole('button', { name: 'Search library' });
			assert.equal(await trigger.count(), 0);
			const input = page.getByRole('combobox', { name: 'Search library' });
			await input.waitFor();
			const recent = page.getByRole('option', { name: 'fixture.txt' });
			await recent.waitFor();
			assert.equal(await input.evaluate(input => document.activeElement === input), true);
			await input.press('ArrowDown');
			assert.equal(await recent.getAttribute('aria-selected'), 'false');
			await input.press('ArrowUp');
			await input.fill('fixture');
			await recent.waitFor();
			await input.press('Enter');
			const preview = page.getByRole('dialog', { name: 'fixture.txt' });
			await preview.waitFor();
			await page.keyboard.press('Escape');
			await preview.waitFor({ state: 'hidden' });
			assert.equal(await input.inputValue(), 'fixture');
			await page.waitForFunction(() => document.activeElement?.getAttribute('role') === 'combobox');
			await page.keyboard.press('Control+c');
			await input.waitFor({ state: 'hidden' });
			assert.equal(await page.evaluate(() => navigator.clipboard.readText()), `${baseURL}/fixture.txt`);
			assert.equal(page.url(), `${baseURL}/uploads?page=2`);
			await sidebarSearch.click();
			await input.waitFor();
			await input.press('Escape');
			await input.waitFor({ state: 'hidden' });
			const galleryPreview = page.getByRole('link', { name: /Preview page-2/ }).first();
			await galleryPreview.click();
			await page.getByRole('dialog', { name: 'page-2.txt' }).waitFor();
			await page.keyboard.press('Escape');
			await page.getByRole('dialog', { name: 'page-2.txt' }).waitFor({ state: 'detached' });
			await page.keyboard.press('Meta+k');
			await input.fill('create folder');
			await page.getByRole('option', { name: 'Create folder' }).click();
			await page.getByRole('dialog', { name: 'Create folder' }).waitFor();
			await page.keyboard.press('Escape');
			await page.setViewportSize({ width: 375, height: 812 });
			await trigger.click();
			await input.waitFor();

			await page.waitForFunction(() => document.querySelector('[data-palette]')?.clientHeight >= 790);
			await input.fill('Weekend');
			await page
				.getByRole('group', { name: 'Folders' })
				.getByRole('option', { name: 'Weekend projects' })
				.click();
			await page.waitForURL('**/folders/collection');
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
);
