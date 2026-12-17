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
			await queue.getByRole('button', { name: /Uploading 1 file/ }).waitFor();
			await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
			await page.getByRole('heading', { name: 'Your library' }).waitFor();
			await queue.getByRole('button', { name: /Uploading 1 file/ }).waitFor();
			const trigger = queue.getByRole('button', { name: /Uploading 1 file/ });
			const rows = queue.locator('.upload-file-row');
			assert.equal(await rows.count(), 0);
			const pill = await queue.boundingBox();
			const samples = await queue.evaluate(async element => {
				const sizes = [];
				element.querySelector('.expand').click();
				for (let frame = 0; frame < 40; frame++) {
					await new Promise(resolve => requestAnimationFrame(resolve));
					const rect = element.getBoundingClientRect();
					sizes.push({ height: rect.height, bottom: rect.bottom });
					if (!element.getAnimations().length) break;
				}
				return sizes;
			});
			const panel = await queue.boundingBox();
			assert.equal(
				await queue.evaluate(el => {
					const style = getComputedStyle(el);
					return style.transitionDuration.split(', ')[style.transitionProperty.split(', ').indexOf('height')];
				}),
				'0.25s'
			);
			assert.ok(samples.some(size => size.height > pill.height && size.height < panel.height));
			assert.ok(samples.every(size => Math.abs(size.bottom - (pill.y + pill.height)) < 1));
			await rows.first().waitFor();
			await queue.getByRole('button', { name: 'Minimize uploads' }).press('Escape');
			await rows.first().waitFor({ state: 'detached' });
			assert.ok(await trigger.evaluate(button => document.activeElement === button));
			await queue.getByRole('progressbar', { name: 'Overall upload progress' }).waitFor();
			firstChunk.resolve();
			await queue.getByRole('button', { name: /Uploads finished/ }).waitFor();
			await pasteAndStart();
			await page.getByRole('button', { name: 'Upload files to your library', exact: true }).focus();
			await pasteAndStart({ focused: true });
			await queue.getByRole('button', { name: /Uploads finished/ }).waitFor();

			await page.goto(`${baseURL}/folders`);
			await page.getByRole('button', { name: 'Upload files to Weekend projects', exact: true }).focus();
			await pasteAndStart({ focused: true });
			await queue.getByRole('button', { name: /Uploads finished/ }).waitFor();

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
				await queue.getByRole('button', { name: /Uploads finished/ }).waitFor();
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

test(
	'touch drawer keeps bulk actions independent of filters and waits for server confirmation',
	{ skip: !baseURL || !playwrightModule, timeout: 30000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		const gate = Promise.withResolvers();
		try {
			const context = await browser.newContext({
				hasTouch: true,
				viewport: { width: 320, height: 600 },
				reducedMotion: 'reduce'
			});
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			page.setDefaultTimeout(5000);
			const sessions = [];
			let rejected = false;
			await page.route('**/api/v1/upload-sessions**', async route => {
				const request = route.request();
				const descriptor = { totalChunks: 1, expiresAt: '2030-01-01T00:00:00Z' };
				if (request.method() === 'POST') {
					sessions.push(request.postDataJSON());
					if (!rejected && request.postDataJSON().filename === 'retry.png') {
						rejected = true;
						return route.fulfill({ status: 400, json: { message: 'Upload rejected' } });
					}
					return route.fulfill({
						status: 201,
						json: { ...descriptor, sessionUuid: `touch-${sessions.length}` }
					});
				}
				if (request.method() === 'PUT') {
					await gate.promise;
					return route.fulfill({ status: 204 });
				}
				if (request.method() === 'DELETE') return route.fulfill({ status: 204 });
				return route.fulfill({ json: { ...descriptor, status: 'completed', receivedChunks: [0] } });
			});
			await page.goto(`${baseURL}/folders/collection`);
			await page
				.getByRole('button', { name: 'Upload files', exact: true })
				.and(page.locator('button:enabled'))
				.waitFor();
			await paste(page);
			const pill = page.getByRole('region', { name: 'Upload queue' });
			const queue = page.getByRole('dialog', { name: 'Upload queue' });
			const expand = pill.getByRole('button', { name: /Expand uploads/ });
			const button = name => queue.getByRole('button', { name });
			await pill.getByRole('button', { name: 'Pause all' }).tap();
			await pill.getByRole('button', { name: /Expand uploads: Uploads paused/ }).waitFor();
			await pill.getByRole('button', { name: 'Resume all' }).tap();
			const picker = page.waitForEvent('filechooser');
			await page.getByRole('button', { name: 'Upload files', exact: true }).tap();
			const file = { name: '新規画像.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
			await (await picker).setFiles([file, { ...file, name: 'retry.png' }]);
			await expand.tap();
			await button('All files 3').waitFor();
			await button('Failed 1').waitFor();
			assert.equal(await queue.locator('footer').count(), 0);
			assert.ok(await queue.locator('.toolbar').evaluate(el => el.scrollWidth === el.clientWidth));
			assert.equal(await queue.getByRole('heading', { name: 'Uploads finished' }).count(), 0);
			assert.equal(await queue.evaluate(el => getComputedStyle(el.parentElement).animationDuration), '0s');
			await button(/Completed/).tap();
			await button('More actions').tap();
			await page.getByRole('menuitem', { name: 'Cancel all' }).waitFor();
			await page.keyboard.press('Escape');
			await page.getByRole('menu').waitFor({ state: 'hidden' });
			await button('More actions').tap();
			await page.getByRole('menuitem', { name: 'Cancel all' }).tap();
			await page.getByRole('button', { name: 'Keep uploading' }).tap();
			await button(/All files/).tap();
			assert.equal(await queue.locator('.upload-file-row').count(), 3);
			assert.equal(await queue.evaluate(el => el.scrollWidth === el.clientWidth), true);
			gate.resolve();
			await queue.getByRole('heading', { name: 'Uploads finished' }).waitFor();
			assert.equal(await queue.locator('.heading .sub').count(), 0);
			// Touch the expanded hit area below the visible bar and drag past its bounds.
			const cdp = await context.newCDPSession(page);
			const grip = await queue.locator('[data-slot="sheet-handle"]').boundingBox();
			const touch = (type, offset) =>
				cdp.send('Input.dispatchTouchEvent', {
					type,
					touchPoints: offset === undefined ? [] : [{ x: grip.x + grip.width / 2, y: grip.y + 30 + offset }]
				});
			const initial = await queue.boundingBox();
			await touch('touchStart', 0);
			await touch('touchMove', 14);
			await touch('touchEnd');
			assert.equal((await queue.boundingBox()).y, initial.y);
			await touch('touchStart', 0);
			await touch('touchMove', 96);
			await touch('touchCancel');
			assert.equal((await queue.boundingBox()).y, initial.y);
			await touch('touchStart', 0);
			await touch('touchMove', 96);
			await page.waitForFunction(
				top => document.querySelector('.upload-island[data-sheet]').getBoundingClientRect().top > top + 90,
				initial.y
			);
			const moved = await queue.boundingBox();
			assert.ok(moved.y > initial.y + 90);
			await touch('touchEnd');

			await queue.waitFor({ state: 'detached' });
			await pill.locator('.quick small').filter({ hasText: '2 completed · 1 failed' }).waitFor();
			await expand.tap();
			assert.equal(await queue.getByRole('progressbar').count(), 0);
			await queue.waitFor();
			await page.touchscreen.tap(100, 10);
			await queue.waitFor({ state: 'detached' });
			await expand.tap();
			await button('Failed 1').tap();
			assert.equal(await queue.locator('.upload-file-row').count(), 1);
			await button('Retry retry.png').tap();
			await button('Failed 0').waitFor();
			await button('Completed 3').waitFor();
			assert.equal(await queue.locator('.heading .sub').count(), 0);
			assert.ok(sessions.every(session => session.folderUuid === 'collection'));
			await button('More actions').tap();
			await page.getByRole('menuitem', { name: 'Clear completed' }).tap();
			await queue.waitFor({ state: 'detached' });
			await pill.waitFor({ state: 'detached' });
		} finally {
			gate.resolve();
			await browser.close();
		}
	}
);
