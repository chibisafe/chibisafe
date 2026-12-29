import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicFolder } from './fixtures/publicSharing.ts';

// Run only against the isolated navigation fixture and a production frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const enabled = Boolean(baseURL && fixtureURL && playwrightModule);

test(
	'public shares load versioned thumbnails through the media proxy',
	{ skip: !enabled, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			const page = await browser.newPage();
			const files = [
				{
					...publicFolder.coverImage,
					uuid: 'local',
					identifier: 'local',
					filename: 'local.png',
					thumbnailVersion: '1796572076549'
				},
				{
					...publicFolder.coverImage,
					uuid: 'remote',
					identifier: 'remote',
					filename: 'remote.png',
					thumbnailVersion: '01KBZHME11CHZ3NQDWV1VB8GNT'
				}
			];
			await page.route('**/api/v1/folders/public/shared/files?*', route =>
				route.fulfill({ json: { count: files.length, results: files } })
			);
			await page.goto(`${baseURL}/share/shared`);
			for (const file of files) {
				const image = page.getByRole('img', { name: file.filename, exact: true });
				await image.waitFor();
				assert.equal(
					await image.getAttribute('src'),
					`/thumbnails/${file.identifier}.webp?v=${file.thumbnailVersion}`
				);
				await page.waitForFunction(
					name => document.querySelector(`img[alt="${name}"]`)?.naturalWidth > 0,
					file.filename
				);
			}
		} finally {
			await browser.close();
		}
	}
);

test(
	'public shares preview files read-only in masonry and list views',
	{ skip: !enabled, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			const page = await browser.newPage();
			page.setDefaultTimeout(5000);
			const privateRequests = [];
			page.on('request', request => {
				if (new URL(request.url()).pathname.startsWith('/api/v1/files/')) privateRequests.push(request.url());
			});
			const files = [
				{ ...publicFolder.coverImage, filename: 'gallery-3.gif', identifier: 'gallery-3' },
				{
					...publicFolder.coverImage,
					uuid: 'text',
					filename: 'notes.txt',
					identifier: 'notes',
					fileMetadata: null
				},
				{
					...publicFolder.coverImage,
					uuid: 'binary',
					filename: 'large.bin',
					identifier: 'large',
					fileMetadata: {
						...publicFolder.coverImage.fileMetadata,
						mimeType: 'application/octet-stream',
						size: 2 ** 24
					}
				}
			];
			await page.route('**/api/v1/folders/public/shared/files?*', route =>
				route.fulfill({ json: { count: files.length, results: files } })
			);
			await page.route('**/api/media/notes.txt', route => route.fulfill({ body: 'Public text content' }));
			await page.goto(`${baseURL}/share/shared`);
			const image = page.getByRole('link', { name: 'Preview gallery-3.gif' });
			const popup = page.context().waitForEvent('page');
			await image.click({ button: 'middle' });
			const tab = await popup;
			await tab.waitForURL('**/gallery-3.gif');
			await tab.close();
			const dialog = page.getByRole('dialog');
			assert.equal(await dialog.count(), 0);
			await image.click();
			await dialog.getByRole('link', { name: 'Download' }).waitFor();
			assert.equal(
				await dialog.getByRole('link', { name: 'Download' }).getAttribute('href'),
				'/api/media/gallery-3.gif'
			);
			assert.equal(
				await dialog.getByRole('button', { name: /information|delete|regenerate|quarantine/i }).count(),
				0
			);
			const download = page.waitForEvent('download');
			await dialog.getByRole('link', { name: 'Download' }).click();
			assert.equal((await download).suggestedFilename(), 'gallery-3.gif');
			await page.keyboard.press('ArrowRight');
			await dialog.getByText('Public text content').waitFor();
			await dialog.getByRole('button', { name: 'Next file' }).click();
			await dialog.getByText(/Text previews are limited/).waitFor();
			assert.doesNotMatch(await dialog.innerText(), /Original Filename|Ownership|Folders|IP address/);
			await dialog.getByRole('button', { name: 'Close preview' }).click();
			await page.getByRole('button', { name: 'List view' }).click();
			await page.setViewportSize({ width: 390, height: 840 });
			await page
				.getByRole('list', { name: 'Shared files' })
				.getByRole('link', { name: 'Preview notes.txt' })
				.click();
			await dialog.getByRole('button', { name: 'More file actions' }).click();
			const menu = page.getByRole('menu');
			await menu.getByText('Download').waitFor();
			assert.doesNotMatch(await menu.innerText(), /information|delete|regenerate|quarantine/i);
			assert.deepEqual(privateRequests, []);
		} finally {
			await browser.close();
		}
	}
);

for (const signedIn of [false, true]) {
	test(
		`Escape dismisses the preview after navigating to both ends of a ${signedIn ? 'signed-in shared folder' : 'public share'}`,
		{ skip: !enabled, timeout: 30_000 },
		async () => {
			const { chromium } = await import(playwrightModule);
			const browser = await chromium.launch();
			try {
				const page = await browser.newPage();
				page.setDefaultTimeout(5000);
				const files = [1, 2, 3].map(index => ({
					...publicFolder.coverImage,
					uuid: `gallery-${index}`,
					identifier: `gallery-${index}`,
					filename: `gallery-${index}.webp`,
					isOwner: false
				}));
				if (signedIn) {
					await page.context().addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
					await page.route('**/api/v1/folders/collection', route =>
						route.fulfill({ json: { ...publicFolder, uuid: 'collection', isOwner: false } })
					);
				}
				await page.route(signedIn ? '**/api/v1/search?*' : '**/api/v1/folders/public/shared/files?*', route =>
					route.fulfill({ json: { count: files.length, results: files } })
				);
				await page.route('**/gallery-*.webp', route =>
					route.fulfill({ path: new URL('./fixtures/gallery-thumbnail.webp', import.meta.url).pathname })
				);
				await page.goto(baseURL + (signedIn ? '/folders' : '/share/shared'));
				if (signedIn) await page.locator('a[href^="/folders/collection"]').first().click();
				await page.getByRole('link', { name: /Preview gallery-1.webp/ }).click();
				const dialog = page.getByRole('dialog');
				const preview = index => page.getByRole('dialog', { name: files[index].filename });
				await dialog.getByRole('button', { name: 'Next file' }).click();
				await preview(1).waitFor();
				await page.keyboard.press('ArrowRight');
				await preview(2).waitFor();
				assert.ok(await dialog.evaluate(element => element.matches(':focus-within')));
				await dialog.getByRole('button', { name: 'Previous file' }).click();
				await preview(1).waitFor();
				await page.keyboard.press('ArrowLeft');
				await preview(0).waitFor();
				await page.keyboard.press('Escape');
				await dialog.waitFor({ state: 'hidden' });
			} finally {
				await browser.close();
			}
		}
	);
}

async function settleGalleryScroll(page, target) {
	await target.scrollIntoViewIfNeeded();
	// Masonic temporarily disables hit testing while its viewport is scrolling.
	await page.waitForFunction(() => {
		const list = document.querySelector('[data-library-card]')?.closest('[role="list"]');
		return list && getComputedStyle(list).pointerEvents !== 'none';
	});
}

async function withGallery(options, run, path = '/uploads') {
	const { chromium } = await import(playwrightModule);
	const browser = await chromium.launch();
	try {
		await fetch(`${fixtureURL}/__fixture?count=50&thumbnailFiles=true`, { method: 'POST' });
		const context = await browser.newContext(options);
		await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
		const page = await context.newPage();
		page.setDefaultTimeout(10_000);
		const mediaRequests = [];
		const errors = [];
		page.on('request', request => {
			const path = new URL(request.url()).pathname;
			if (path.startsWith('/thumbnails/') || path.endsWith('.gif')) mediaRequests.push(path);
		});
		page.on('pageerror', error => errors.push(error.message));
		await page.goto(`${baseURL}${path}`);
		await page.evaluate(() => document.fonts.ready);
		await page.waitForFunction(
			() => document.querySelector('button[aria-label="Upload files"]')?.disabled === false
		);
		await page.waitForFunction(
			() => document.querySelector('[data-library-card] img[src], [role="row"] img[src]')?.complete
		);
		await run(page, mediaRequests);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
}

test(
	'gallery defers offscreen stills and loads video only for hover or keyboard focus',
	{
		skip: !enabled,
		timeout: 60_000
	},
	async () =>
		withGallery({ viewport: { width: 1280, height: 800 } }, async (page, requests) => {
			const stills = () => requests.filter(path => path.endsWith('.webp'));
			const videos = () => requests.filter(path => path.endsWith('.webm'));
			const initialStills = stills().length;
			assert.ok(initialStills > 0 && initialStills < 50, `initial image requests: ${initialStills}`);
			assert.deepEqual(videos(), []);
			assert.equal(await page.locator('[data-library-card] video').count(), 0);
			assert.equal(
				await page
					.locator('[data-library-card] img[src]')
					.evaluateAll(
						images => images.filter(image => getComputedStyle(image).visibility === 'hidden').length
					),
				0,
				'hidden measurement cells must not request thumbnails'
			);

			const first = page.getByRole('link', { name: 'Preview Gallery file 0 (video)', exact: true });
			await settleGalleryScroll(page, first);
			const bounds = await first.boundingBox();
			await first.hover();
			const video = page.locator('[data-library-card] video');
			await page.waitForFunction(() => document.querySelector('[data-library-card] video')?.readyState >= 2);
			assert.equal(await video.count(), 1);
			assert.ok(videos().length > 0);
			assert.ok(videos().every(path => path.endsWith('/gallery-0.webm')));
			const previewBounds = await first.boundingBox();
			assert.equal(previewBounds.width, bounds.width, 'preview must preserve card width');
			assert.equal(previewBounds.height, bounds.height, 'preview must preserve card height');
			await page.evaluate(() => {
				window.detachedPreview = document.querySelector('[data-library-card] video');
			});
			await page.mouse.move(0, 0);
			await video.waitFor({ state: 'detached' });
			assert.equal(
				await page.evaluate(() => window.detachedPreview.paused && !window.detachedPreview.hasAttribute('src')),
				true
			);

			await page.keyboard.press('Tab');
			await first.focus();
			await video.waitFor();
			await page.getByRole('link', { name: 'Preview Gallery file 1', exact: true }).focus();
			await video.waitFor({ state: 'detached' });

			await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
			await page.waitForFunction(
				before =>
					performance
						.getEntriesByType('resource')
						.filter(entry => entry.name.includes('/thumbnails/') && entry.name.includes('.webp')).length >
					before,
				initialStills
			);
			assert.ok(stills().length > initialStills, 'scrolling should request newly visible thumbnails');
		})
);

test(
	'GIF cards show the play icon and load their original only on hover or keyboard focus',
	{ skip: !enabled, timeout: 60_000 },
	async () =>
		withGallery({ viewport: { width: 1280, height: 800 } }, async (page, requests) => {
			const link = page.getByRole('link', { name: 'Preview Gallery file 3 (GIF)', exact: true });
			const card = page.locator('[data-library-card]').filter({ has: link });
			const poster = card.locator('img[alt="gallery-3"]');
			const gif = card.locator('img[src="/gallery-3.gif"]');
			const gifRequests = () => requests.filter(path => path.endsWith('.gif'));
			await settleGalleryScroll(page, link);
			assert.equal(await card.locator('svg.lucide-play').isVisible(), true);
			assert.equal(await poster.evaluate(image => getComputedStyle(image).opacity), '1');
			assert.deepEqual(gifRequests(), []);

			const bounds = await link.boundingBox();
			await link.hover();
			await card.locator('img[data-gif-loaded="true"]').waitFor();
			assert.deepEqual(gifRequests(), ['/gallery-3.gif']);
			assert.equal(await poster.evaluate(image => getComputedStyle(image).opacity), '0');
			assert.equal((await link.boundingBox()).height, bounds.height);
			await page.mouse.move(0, 0);
			await gif.waitFor({ state: 'detached' });
			assert.equal(await poster.evaluate(image => getComputedStyle(image).opacity), '1');

			await page.keyboard.press('Tab');
			await link.focus();
			await gif.waitFor();
			await page.getByRole('link', { name: 'Preview Gallery file 1', exact: true }).focus();
			await gif.waitFor({ state: 'detached' });
		})
);

test(
	'touch reveal keeps NSFW masking independent and does not start hover video',
	{
		skip: !enabled,
		timeout: 60_000
	},
	async () =>
		withGallery(
			{ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true },
			async (page, requests) => {
				const reveal = page.getByRole('button', {
					name: 'Show NSFW thumbnail for Gallery file 2',
					exact: true
				});
				await settleGalleryScroll(page, reveal);
				await reveal.tap();
				await page
					.getByRole('button', { name: 'Blur NSFW thumbnail for Gallery file 2', exact: true })
					.waitFor();
				assert.equal(await page.locator('[data-library-card] video').count(), 0);
				assert.deepEqual(
					requests.filter(path => path.endsWith('.webm')),
					[]
				);
				assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
			}
		)
);

test(
	'list thumbnails reserve their dimensions and load new sources when scrolled into view',
	{ skip: !enabled, timeout: 60_000 },
	async () =>
		withGallery(
			{ viewport: { width: 1280, height: 800 } },
			async (page, requests) => {
				const initialRequests = requests.length;
				assert.ok(initialRequests > 0 && initialRequests < 50);
				assert.equal(await page.locator('[role="row"] img').count(), 50);
				assert.deepEqual(
					await page
						.locator('[role="row"] img')
						.first()
						.evaluate(image => {
							const rect = image.getBoundingClientRect();
							return { width: rect.width, height: rect.height };
						}),
					{ width: 44, height: 44 }
				);
				await page
					.getByRole('button', { name: 'Preview thumbnail for Gallery file 49', exact: true })
					.scrollIntoViewIfNeeded();
				await page.waitForFunction(() => document.querySelector('img[src*="/gallery-49.webp"]')?.complete);
				assert.ok(requests.length > initialRequests);
				assert.deepEqual(
					requests.filter(path => path.endsWith('.webm')),
					[]
				);
			},
			'/uploads?view=list'
		)
);
