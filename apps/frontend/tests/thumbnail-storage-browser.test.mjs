import assert from 'node:assert/strict';
import { test } from 'node:test';

// Run against the isolated navigation fixture and a production frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'admin thumbnail storage applies only on Save changes and requires S3 mode',
	{ skip: !baseURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			page.setDefaultTimeout(5000);
			let mode = 's3';
			let storeThumbnails = false;
			let rejectSave = false;
			const patches = [];
			await page.route('**/api/v1/settings', route =>
				route.fulfill({
					json: {
						defaultUserStorageQuota: { type: 'number', value: -1 },
						uploadMaxSize: { type: 'number', value: 1_000_000_000 },
						fileIdentifierLength: { type: 'number', value: 26 },
						folderIdentifierLength: { type: 'number', value: 26 },
						postProcessingConcurrency: { type: 'number', value: 2 }
					}
				})
			);
			await page.route('**/api/v1/settings/upload-storage', async route => {
				if (route.request().method() === 'PATCH') {
					const body = route.request().postDataJSON();
					patches.push(body);
					if (rejectSave) return route.fulfill({ status: 500, json: { message: 'Could not save storage.' } });
					storeThumbnails = body.s3.storeThumbnails;
					return route.fulfill({ status: 204 });
				}
				return route.fulfill({
					json: {
						mode,
						source: 'api',
						s3: {
							bucket: 'fixture',
							region: 'us-east-1',
							endpoint: null,
							forcePathStyle: false,
							prefix: '',
							credentialSource: 'aws',
							storeThumbnails
						}
					}
				});
			});

			await page.goto(`${baseURL}/uploads?admin=settings`);
			const setting = page.getByRole('switch', { name: 'Store thumbnails in S3' });
			const save = page.getByRole('button', { name: 'Save changes', exact: true });
			const saved = page.getByText('Settings saved.', { exact: true });
			await setting.and(page.locator(':enabled')).waitFor({ state: 'attached' });
			assert.equal(await setting.isChecked(), false);
			await setting.press('Space');
			assert.equal(await setting.isChecked(), true);

			await page.reload();
			await setting.and(page.locator(':enabled')).waitFor({ state: 'attached' });
			assert.equal(await setting.isChecked(), false);
			assert.deepEqual(patches, []);
			await setting.press('Space');
			await save.click();
			await saved.waitFor();
			assert.equal(await setting.isChecked(), true);

			await page.setViewportSize({ width: 1280, height: 800 });
			await page.reload();
			await setting.and(page.locator(':checked')).waitFor({ state: 'attached' });
			assert.equal(await setting.isChecked(), true);

			rejectSave = true;
			await setting.press('Space');
			await save.click();
			await page.getByText('Other settings were saved. Could not save storage.', { exact: true }).waitFor();
			assert.equal(await setting.isChecked(), false);
			rejectSave = false;
			await save.click();
			await saved.waitFor();
			assert.equal(await setting.isChecked(), false);
			assert.deepEqual(patches, [
				{ s3: { storeThumbnails: true } },
				{ s3: { storeThumbnails: false } },
				{ s3: { storeThumbnails: false } }
			]);

			mode = 'local';
			await page.reload();
			await page.getByText('Requires S3 upload storage.', { exact: true }).waitFor();
			assert.equal(await setting.isDisabled(), true);
			await save.click();
			await saved.waitFor();
			assert.equal(patches.length, 3);
		} finally {
			await browser.close();
		}
	}
);
