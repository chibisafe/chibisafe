import assert from 'node:assert/strict';
import { test } from 'node:test';

// Run only against the isolated navigation fixture, never a real backend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'file information keeps one membership section through direct Enter, arrow selection, and removal',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 60_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			await fetch(`${fixtureURL}/__fixture?count=1&memberships=true`, { method: 'POST' });
			const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			page.setDefaultTimeout(10_000);
			const errors = [];
			page.on('pageerror', error => errors.push(error.message));
			page.on('console', message => {
				if (message.type() === 'error' && /same key/.test(message.text())) errors.push(message.text());
			});
			await page.route('**/fixture.png', route =>
				route.fulfill({
					contentType: 'image/png',
					body: Buffer.from(
						'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQ0AAAAASUVORK5CYII=',
						'base64'
					)
				})
			);
			await page.goto(`${baseURL}/uploads`);
			await page.getByRole('link', { name: 'Preview fixture.png', exact: true }).click();
			await page.getByRole('button', { name: 'Show file information', exact: true }).click();
			const sheet = page.getByRole('dialog', { name: 'File Information', exact: true });
			await sheet.getByRole('button', { name: 'Remove Existing folder from folders', exact: true }).waitFor();
			const folders = sheet.getByRole('combobox', { name: 'Folders', exact: true });
			const tags = sheet.getByRole('combobox', { name: 'Tags', exact: true });
			const assertSingleSection = async () => {
				assert.equal(await folders.count(), 1);
				assert.equal(await tags.count(), 1);
				assert.equal(await sheet.getByRole('textbox', { name: 'Original Filename', exact: true }).count(), 1);
			};
			const waitForIdle = () =>
				page.waitForFunction(() => {
					const input = document.querySelector('[role="dialog"] input[placeholder="Select folders…"]');
					return input && !input.disabled && input.value === '';
				});
			await assertSingleSection();
			for (const arrowSelection of [false, true, false]) {
				await folders.fill('Weekend');
				await page.getByRole('option', { name: 'Weekend projects', exact: true }).waitFor();
				assert.equal(await folders.getAttribute('aria-activedescendant'), null);
				if (arrowSelection) await folders.press('ArrowDown');
				await folders.press('Enter');
				await waitForIdle();
				await assertSingleSection();
				await sheet.getByRole('button', { name: 'Remove Weekend projects from folders', exact: true }).click();
				await waitForIdle();
				await assertSingleSection();
				assert.equal(
					await sheet.getByRole('list', { name: 'Attached folders', exact: true }).innerText(),
					'Existing folder'
				);
			}
			await tags.fill('Inspiration');
			await page.getByRole('option', { name: 'Inspiration', exact: true }).waitFor();
			await tags.press('Enter');
			await sheet.getByRole('button', { name: 'Remove Inspiration from tags', exact: true }).waitFor();
			await waitForIdle();
			await assertSingleSection();
			assert.deepEqual(errors, []);
			const { requests } = await (await fetch(`${fixtureURL}/__fixture`)).json();
			const mutations = requests.filter(request => request.path === '/api/v1/file-memberships');
			assert.deepEqual(
				mutations.map(request => request.body.operation),
				['add', 'remove', 'add', 'remove', 'add', 'remove', 'add']
			);
			assert.equal(mutations.at(-1).body.targetType, 'tag');
		} finally {
			await browser.close();
		}
	}
);
