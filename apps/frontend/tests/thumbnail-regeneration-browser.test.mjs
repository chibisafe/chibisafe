import assert from 'node:assert/strict';
import { test } from 'node:test';

const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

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
			const requests = async () => (await (await fetch(`${fixtureURL}/__fixture`)).json()).requests;
			const release = result =>
				fetch(`${fixtureURL}/__fixture/regeneration?result=${result}`, { method: 'POST' });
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
				for (let attempt = 0; attempt < 150; attempt += 1) {
					const state = await (await fetch(`${fixtureURL}/__fixture`)).json();
					if (state.pendingRegenerations === 1) return;
					await new Promise(resolve => setTimeout(resolve, 100));
				}
				assert.fail('Regeneration did not reach the backend fixture');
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
				(await requests()).find(request => request.path.endsWith('/bulk-regenerate-thumbnails')).body.uuids,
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
