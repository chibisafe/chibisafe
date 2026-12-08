import assert from 'node:assert/strict';
import { test } from 'node:test';

const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const readFixture = async () => (await fetch(`${fixtureURL}/__fixture`)).json();
const release = (result = 'success') =>
	fetch(`${fixtureURL}/__fixture/regeneration?result=${result}`, { method: 'POST' });

async function waitForRegeneration() {
	for (let attempt = 0; attempt < 150; attempt += 1) {
		if ((await readFixture()).pendingRegenerations === 1) return;
		await new Promise(resolve => setTimeout(resolve, 100));
	}
	assert.fail('Regeneration did not reach the backend fixture');
}

test(
	'bulk thumbnail regeneration frees the dialog and survives new selections, navigation, and failures',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 120_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			await fetch(`${fixtureURL}/__fixture?count=3&thumbnails=true`, { method: 'POST' });
			const context = await browser.newContext();
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			page.setDefaultTimeout(15_000);
			const errors = [];
			page.on('pageerror', error => errors.push(error.message));
			const select = number =>
				page
					.getByRole('row')
					.filter({ has: page.getByRole('button', { name: `Preview fixture-${number}.txt`, exact: true }) })
					.getByRole('checkbox');
			const check = async number => {
				await select(number).focus();
				await select(number).press('Space');
			};
			const start = async () => {
				await page.waitForFunction(
					() => document.querySelector('button[aria-label="Upload files"]')?.disabled === false
				);
				await check(1);
				await check(2);
				await page.getByRole('button', { name: 'Actions', exact: true }).click();
				await page.getByRole('menuitem', { name: 'Regenerate thumbnails', exact: true }).click();
				const dialog = page.getByRole('dialog', { name: 'Regenerate thumbnails', exact: true });
				await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
				await dialog.waitFor({ state: 'hidden' });
				await page.getByText('Regenerating thumbnails…', { exact: true }).waitFor();
				await select(1).waitFor();
				assert.equal(await select(1).isChecked(), false);
				await page.waitForFunction(() => document.querySelectorAll('[role="dialog"]').length === 0);
				await waitForRegeneration();
			};
			await page.goto(`${baseURL}/uploads?view=list`);
			await start();
			// Keep a new selection and another dialog usable while regeneration is outstanding.
			await check(3);
			await page.getByRole('button', { name: 'Actions', exact: true }).click();
			await page.getByRole('menuitem', { name: 'Delete files', exact: true }).click();
			const deletion = page.getByRole('dialog', { name: 'Delete files', exact: true });
			await deletion.getByRole('button', { name: 'Cancel', exact: true }).click();
			// The old frontend's backend deadline was 30 seconds.
			await page.waitForTimeout(31_000);
			await page.getByText('Regenerating thumbnails…', { exact: true }).waitFor();
			await release('success');
			await page.getByText('Thumbnails: 2 regenerated, 0 skipped, 0 failed.', { exact: true }).waitFor();
			assert.equal(await select(3).isChecked(), true);
			assert.deepEqual(
				(await readFixture()).requests.find(request => request.path.endsWith('/bulk-regenerate-thumbnails'))
					.body.uuids,
				['file-1', 'file-2']
			);
			await page.getByRole('button', { name: 'Reset selection', exact: true }).click();
			await start();
			await page.locator('nav[aria-label="Dashboard navigation"] a[href="/folders"]').first().click();
			await page.getByRole('searchbox', { name: 'Search folders' }).waitFor();
			await release('partial');
			await page.getByText('Thumbnails: 1 regenerated, 0 skipped, 1 failed.', { exact: true }).waitFor();
			await page.goto(`${baseURL}/uploads?view=list`);
			for (const result of ['error', 'disconnect']) {
				await start();
				await release(result);
				await page
					.getByText(
						result === 'error'
							? 'Thumbnail worker unavailable.'
							: 'Could not confirm thumbnail regeneration. Some files may have finished. Refresh before retrying.',
						{ exact: true }
					)
					.waitFor();
				assert.equal(await page.getByRole('dialog').count(), 0);
			}
			assert.deepEqual(errors, []);
		} finally {
			await browser.close();
		}
	}
);

test(
	'All files lets a manager regenerate thumbnails for another user and an anonymous uploader',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 45_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			await fetch(`${fixtureURL}/__fixture?thumbnails=true`, { method: 'POST' });
			const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			const preview = index => page.getByRole('button', { name: `Preview Gallery file ${index}`, exact: true });
			const regenerateSelection = async () => {
				await page.getByRole('button', { name: 'Actions', exact: true }).click();
				await page.getByRole('menuitem', { name: 'Regenerate thumbnails', exact: true }).click();
				await page
					.getByRole('dialog', { name: 'Regenerate thumbnails', exact: true })
					.getByRole('button', { name: 'Apply' })
					.click();
			};
			const select = index =>
				page
					.getByRole('row')
					.filter({ has: preview(index) })
					.getByRole('checkbox')
					.press('Space');
			const finishRegeneration = async result => {
				await waitForRegeneration();
				await release(result);
			};
			const completed = page.getByText('Thumbnail regenerated.', { exact: true });
			await page.goto(`${baseURL}/admin/files?view=list`);
			await select(0);
			await regenerateSelection();
			await finishRegeneration();
			await completed.waitFor();
			await select(0);
			await select(1);
			await regenerateSelection();
			await finishRegeneration();
			await page.getByText('Thumbnails: 2 regenerated, 0 skipped, 0 failed.', { exact: true }).waitFor();
			await completed.waitFor({ state: 'hidden' });

			await preview(1).click();
			const regenerateFromToolbar = page.getByRole('button', { name: 'Regenerate thumbnail', exact: true });
			await regenerateFromToolbar.click();
			await finishRegeneration('skipped');
			await page.getByText('Thumbnail regeneration was skipped for this file.', { exact: true }).waitFor();
			await regenerateFromToolbar.click();
			await finishRegeneration();
			await completed.waitFor();
			await completed.waitFor({ state: 'hidden' });

			await page.setViewportSize({ width: 412, height: 800 });
			const regenerateFromMenu = async () => {
				await page.getByRole('button', { name: 'More file actions' }).click();
				await page.getByRole('menuitem', { name: 'Regenerate thumbnail', exact: true }).click();
			};
			await regenerateFromMenu();
			await finishRegeneration('failed');
			await page.getByText('Thumbnail generation failed. Try again.', { exact: true }).waitFor();
			await regenerateFromMenu();
			await finishRegeneration();
			await completed.waitFor();

			const operations = (await readFixture()).requests.filter(request =>
				request.path.includes('regenerate-thumbnail')
			);
			assert.deepEqual(
				operations.map(request => request.path),
				Array(6).fill('/api/v1/files/bulk-regenerate-thumbnails')
			);
			assert.deepEqual(
				operations.map(request => request.body.uuids),
				[['gallery-0'], ['gallery-0', 'gallery-1'], ['gallery-1'], ['gallery-1'], ['gallery-1'], ['gallery-1']]
			);
		} finally {
			await browser.close();
		}
	}
);
