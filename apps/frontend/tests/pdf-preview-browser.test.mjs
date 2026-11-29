import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';

// Use only the isolated navigation fixture described in docs/navigation-performance.md.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'PDF preview uses native same-origin framing, fits mobile, and falls back without a native viewer',
	{ skip: !baseURL || !fixtureURL || !playwrightModule, timeout: 90_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		// The full headless browser includes the native PDF viewer; headless shell does not.
		const browser = await chromium.launch({ channel: 'chromium' });
		try {
			await fetch(`${fixtureURL}/__fixture?count=1&pdf=true`, { method: 'POST' });
			for (const supported of [true, false]) {
				const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
				if (!supported)
					await context.addInitScript(() => {
						Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', { get: () => false });
					});
				await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
				const page = await context.newPage();
				page.setDefaultTimeout(15_000);
				await page.goto(`${baseURL}/uploads`);
				await page.getByRole('link', { name: 'Preview fixture.pdf', exact: true }).click();
				const frame = page.locator('iframe[title="fixture.pdf"]');
				if (supported) {
					await frame.waitFor();
					assert.match(await frame.getAttribute('src'), /^\/api\/media\/fixture.bin\?preview=pdf#/);
					assert.equal(await frame.getAttribute('sandbox'), null);
					const response = await context.request.get(`${baseURL}/api/media/fixture.bin?preview=pdf`);
					assert.equal(response.headers()['content-type'], 'application/pdf');
					assert.match(response.headers()['content-security-policy'], /frame-ancestors 'self'/);
					assert.doesNotMatch(response.headers()['content-security-policy'], /sandbox/);
					assert.equal(response.headers()['x-frame-options'], 'SAMEORIGIN');
					if (!page.frames().some(frame => frame.url().startsWith('chrome-extension://')))
						await page.waitForEvent('framenavigated', {
							predicate: frame => frame.url().startsWith('chrome-extension://')
						});
					assert.ok(page.frames().some(frame => frame.url().startsWith('chrome-extension://')));
					const nativeViewer = page.frames().find(frame => frame.url().startsWith('chrome-extension://'));
					assert.ok(nativeViewer);
					// Wait for a parsed document, rather than merely an iframe load event.
					await nativeViewer.waitForFunction(
						() => document.querySelector('pdf-viewer')?.loadProgress_ === 100
					);
					for (const viewport of [
						{ width: 1280, height: 900 },
						{ width: 390, height: 844 }
					]) {
						await page.setViewportSize(viewport);
						await page.waitForFunction(() => {
							const bounds = document
								.querySelector('iframe[title="fixture.pdf"]')
								?.getBoundingClientRect();
							return (
								bounds &&
								bounds.x >= 0 &&
								bounds.right <= window.innerWidth &&
								bounds.y >= 0 &&
								bounds.bottom <= window.innerHeight
							);
						});
						if (process.env.PDF_PREVIEW_SCREENSHOT_DIR)
							await page.screenshot({
								path: join(process.env.PDF_PREVIEW_SCREENSHOT_DIR, `pdf-modal-${viewport.width}.png`)
							});
						const bounds = await frame.boundingBox();
						assert.ok(bounds && bounds.width > 0 && bounds.height > 0);
						assert.ok(
							bounds.x >= 0 && bounds.x + bounds.width <= viewport.width,
							JSON.stringify({ viewport, bounds })
						);
						assert.ok(
							bounds.y >= 0 && bounds.y + bounds.height <= viewport.height,
							JSON.stringify({ viewport, bounds })
						);
					}
				} else {
					await page.getByText('This browser cannot preview PDFs. Download the file to read it.').waitFor();
					assert.equal(await frame.count(), 0);
				}
				await page.getByRole('link', { name: 'Download', exact: true }).first().waitFor();
				await page.getByRole('link', { name: 'Open in new tab', exact: true }).waitFor();
				await page.getByRole('button', { name: 'Close preview', exact: true }).click();
				assert.equal(await frame.count(), 0);
				await context.close();
			}
		} finally {
			await browser.close();
			await fetch(`${fixtureURL}/__fixture?count=1`, { method: 'POST' });
		}
	}
);
