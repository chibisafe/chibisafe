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
