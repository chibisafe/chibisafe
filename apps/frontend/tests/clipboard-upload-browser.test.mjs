import assert from 'node:assert/strict';
import { test } from 'node:test';

// Use the isolated backend and frontend described in docs/navigation-performance.md.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4WQAAAAASUVORK5CYII=';

async function paste(page, { image = true, focused = false } = {}) {
	return page.evaluate(
		({ png, image, focused }) => {
			const clipboard = new DataTransfer();
			clipboard.setData('text/plain', 'https://example.test/image.png');
			clipboard.setData('text/html', '<img src="https://example.test/image.png">');
			if (image) {
				const bytes = Uint8Array.from(atob(png), char => char.charCodeAt(0));
				clipboard.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
			}
			const target = focused ? document.activeElement : document.body;
			const event = new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true, cancelable: true });
			return !target.dispatchEvent(event);
		},
		{ png, image, focused }
	);
}

test(
	'clipboard files use the visible upload destination and the same queue across navigation',
	{ skip: !baseURL || !playwrightModule, timeout: 45_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		const firstChunk = Promise.withResolvers();
		try {
			const context = await browser.newContext();
			const page = await context.newPage();
			page.setDefaultTimeout(10_000);
			const sessions = [];
			const chunks = [];
			const descriptor = { totalChunks: 1, expiresAt: '2030-01-01T00:00:00Z' };
			await page.route('**/api/v1/upload-sessions**', async route => {
				const request = route.request();
				if (request.method() === 'POST') {
					sessions.push(request.postDataJSON());
					return route.fulfill({
						status: 201,
						json: { ...descriptor, sessionUuid: `paste-${sessions.length}` }
					});
				}
				const sessionUuid = new URL(request.url()).pathname.split('/')[4];
				if (request.method() === 'PUT') {
					chunks.push(request.postDataBuffer());
					if (sessionUuid === 'paste-1') await firstChunk.promise;
					return route.fulfill({ status: 204 });
				}
				return route.fulfill({
					json: { ...descriptor, sessionUuid, status: 'completed', receivedChunks: [0] }
				});
			});
			const openHome = async session => {
				await context.addCookies([{ name: 'files.session_token', value: session, url: baseURL }]);
				const events = page.waitForResponse('**/api/v1/sse');
				await page.goto(baseURL);
				await events;
			};
			const pasteAndStart = async options => {
				const started = page.waitForResponse('**/api/v1/upload-sessions');
				assert.equal(await paste(page, options), true);
				await started;
			};

			await page.goto(baseURL);
			assert.equal(await paste(page), false, 'signed-out homepage');
			await openHome('fixture-read-only');
			assert.equal(await paste(page), false, 'viewer without upload permission');
			await openHome('fixture');
			assert.equal(await paste(page, { image: false }), false, 'text and HTML only');
			await pasteAndStart();
			const queue = page.getByRole('region', { name: 'Upload queue' });
			await queue.getByText('Uploading 1 file…').waitFor();
			await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
			await page.getByRole('heading', { name: 'Your library' }).waitFor();
			await queue.getByText('Uploading 1 file…').waitFor();
			const trigger = queue.getByRole('button', { name: /Uploading 1 file/ });
			const rows = queue.locator('.upload-file-row');
			assert.equal(await rows.count(), 0);
			await trigger.click();
			await rows.first().waitFor();
			await trigger.press('Escape');
			await rows.first().waitFor({ state: 'detached' });
			assert.ok(await trigger.evaluate(button => document.activeElement === button));
			await queue.getByLabel('Overall upload progress').waitFor();
			firstChunk.resolve();
			await queue.getByText('Uploads complete').waitFor();
			await pasteAndStart();
			await page.getByRole('button', { name: 'Upload files to your library', exact: true }).focus();
			await pasteAndStart({ focused: true });
			await queue.getByText('Uploads complete').waitFor();

			await page.goto(`${baseURL}/folders`);
			await page.getByRole('button', { name: 'Upload files to Weekend projects', exact: true }).focus();
			await pasteAndStart({ focused: true });
			await queue.getByText('Uploads complete').waitFor();

			for (const kind of ['folders', 'tags']) {
				await page.goto(`${baseURL}/${kind}/collection`);
				await page
					.getByRole('button', { name: 'Upload files', exact: true })
					.and(page.locator('button:enabled'))
					.waitFor();
				const search = page.getByRole('searchbox', { name: 'Search files' });
				await search.focus();
				assert.equal(await paste(page, { focused: true }), false, 'focused editor');
				await search.blur();
				await pasteAndStart();
				await queue.getByText('Uploads complete').waitFor();
			}
			await page.goto(`${baseURL}/share/shared`);
			assert.equal(await paste(page), false, 'public share');
			assert.deepEqual(
				sessions.map(({ folderUuid, tagUuid }) => [folderUuid, tagUuid]),
				[
					[undefined, undefined],
					[undefined, undefined],
					[undefined, undefined],
					['collection', undefined],
					['collection', undefined],
					[undefined, 'collection']
				]
			);
			const image = Buffer.from(png, 'base64');
			assert.ok(
				sessions.every(session => session.filename === 'image.png' && session.totalSize === image.length)
			);
			assert.equal(chunks.length, sessions.length);
			assert.ok(chunks.every(chunk => chunk.includes(image)));
		} finally {
			firstChunk.resolve();
			await browser.close();
		}
	}
);
