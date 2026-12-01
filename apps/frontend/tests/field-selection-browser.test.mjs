import assert from 'node:assert/strict';
import { test } from 'node:test';

// Opt in against tests/fixtures/navigation-backend.mjs and an isolated frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'dragging beside a field label leaves the placeholder unselected',
	{ skip: !baseURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			const context = await browser.newContext({
				viewport: { width: 1280, height: 720 },
				reducedMotion: 'reduce'
			});
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			await context.route('**/api/v1/auth/passkey/credentials', route => route.fulfill({ json: [] }));
			const page = await context.newPage();
			await page.goto(`${baseURL}/dashboard?settings=passkeys`);

			const field = page.getByRole('textbox', { name: 'Passkey name' });
			const label = page.locator('label').filter({ hasText: 'Passkey name' });
			const placeholder = await field.getAttribute('placeholder');
			await page.locator('[data-entering]').first().waitFor({ state: 'detached' });
			const labelBox = await label.boundingBox();
			const fieldBox = await field.boundingBox();
			assert.ok(placeholder && labelBox && fieldBox);

			const y = (labelBox.y + labelBox.height + fieldBox.y) / 2;
			await page.mouse.move(labelBox.x + labelBox.width + 4, y);
			await page.mouse.down();
			await page.mouse.move(fieldBox.x + fieldBox.width + 22, y, { steps: 12 });
			const selection = await page.evaluate(() => window.getSelection().toString());
			await page.mouse.up();
			assert.ok(!selection.includes(placeholder), 'The page selection should exclude the placeholder');

			await label.click();
			assert.equal(await field.evaluate(input => input === document.activeElement), true);
			await field.fill('My laptop');
			const fieldCenterY = fieldBox.y + fieldBox.height / 2;
			await page.mouse.move(fieldBox.x + fieldBox.width - 12, fieldCenterY);
			await page.mouse.down();
			await page.mouse.move(fieldBox.x + 2, fieldCenterY, { steps: 12 });
			await page.mouse.up();
			assert.equal(
				await field.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd)),
				'My laptop'
			);
		} finally {
			await browser.close();
		}
	}
);
