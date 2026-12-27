import assert from 'node:assert/strict';
import { test } from 'node:test';

const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const skip = !baseURL || !fixtureURL || !playwrightModule;

async function withGallery(view, run, contextOptions = {}) {
	const { chromium } = await import(playwrightModule);
	const browser = await chromium.launch();
	try {
		await fetch(`${fixtureURL}/__fixture?count=50&thumbnailFiles=true`, { method: 'POST' });
		const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...contextOptions });
		await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
		const page = await context.newPage();
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		page.setDefaultTimeout(10_000);
		await page.goto(`${baseURL}/uploads${view === 'list' ? '?view=list' : ''}`);
		await page.waitForFunction(
			() => document.querySelector('button[aria-label="Upload files"]')?.disabled === false
		);
		await run(page);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
	}
}

const selectionBar = page => page.getByRole('region', { name: 'Selection actions' });
const checkboxLabel = checkbox => checkbox.locator('xpath=ancestor::label[1]');
const selectedCount = (page, count) => selectionBar(page).getByText(`${count} selected`, { exact: true }).waitFor();

for (const view of ['masonry', 'list']) {
	test(`Select All uses the loaded page in ${view} and preserves search text selection`, { skip }, async () =>
		withGallery(view, async page => {
			const modifier = await page.evaluate(() =>
				/mac|ipad|iphone/i.test(navigator.userAgentData?.platform ?? navigator.platform) ? 'Meta' : 'Control'
			);
			await page.keyboard.press(`${modifier}+a`);
			await selectedCount(page, 50);
			await selectionBar(page).getByRole('button', { name: 'Reset selection' }).click();
			const search = page.getByRole('searchbox', { name: 'Search files' });
			await search.fill('Gallery');
			await search.press(`${modifier}+a`);
			assert.ok(
				await search.evaluate(input => input.selectionStart === 0 && input.selectionEnd === input.value.length)
			);
			await selectionBar(page).waitFor({ state: 'hidden' });
		})
	);
}

test('holding and dragging on file list preview buttons selects rows without opening a preview', { skip }, async () =>
	withGallery(
		'list',
		async page => {
			const session = await page.context().newCDPSession(page);
			const touch = (type, ...touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
			const points = await Promise.all(
				[0, 1, 2].map(async index => {
					const button = page.getByRole('button', { name: `Preview Gallery file ${index}`, exact: true });
					const box = await button.boundingBox();
					assert.ok(box);
					return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), id: 1 };
				})
			);
			await touch('touchStart', points[0]);
			await touch('touchStart', points[0], { ...points[1], id: 2 });
			await page.waitForTimeout(550);
			await touch('touchEnd');
			// React Aria's fallback click runs after the touch ends.
			await page.waitForTimeout(150);
			assert.equal(await selectionBar(page).count(), 0);
			assert.equal(await page.getByRole('dialog').count(), 0);

			await touch('touchStart', points[0]);
			await selectedCount(page, 1);
			await touch('touchMove', points[1]);
			await selectedCount(page, 2);
			await touch('touchMove', points[2]);
			await selectedCount(page, 3);
			await touch('touchEnd');
			await selectedCount(page, 3);
			assert.equal(await page.getByRole('dialog').count(), 0);
		},
		{ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true }
	)
);

async function checkBlankClick(page, x, y, count) {
	await page.waitForFunction(
		([x, y]) => document.elementFromPoint(x, y) === document.querySelector('.container')?.parentElement,
		[x, y]
	);
	await page.keyboard.down('Shift');
	await page.mouse.click(x, y);
	await page.keyboard.up('Shift');
	await selectedCount(page, count);
	await page.mouse.click(x, y);
	await selectionBar(page).waitFor({ state: 'hidden' });
}

async function selectFirstCard(page) {
	const preview = page.getByRole('link', { name: 'Preview Gallery file 0 (video)', exact: true });
	await preview.scrollIntoViewIfNeeded();
	await page.waitForFunction(() => {
		const gallery = document.querySelector('[data-marquee-surface] [role="list"]');
		return gallery && getComputedStyle(gallery).pointerEvents !== 'none';
	});
	await preview.hover();
	await checkboxLabel(page.getByRole('checkbox', { name: 'Select Gallery file 0', exact: true })).click();
	await selectedCount(page, 1);
}

test('masonry Shift-click and Shift+Space adjust the selection without opening a preview', { skip }, async () =>
	withGallery('masonry', async page => {
		const checkbox = index => page.getByRole('checkbox', { name: `Select Gallery file ${index}`, exact: true });
		await selectFirstCard(page);
		await page.getByRole('button', { name: 'Toggle selection for Gallery file 4', exact: true }).click({
			modifiers: ['Shift'],
			position: { x: 72, y: 52 }
		});
		await selectedCount(page, 5);
		await page.getByText('Range start', { exact: true }).waitFor();
		await checkbox(2).press('Shift+Space');
		await selectedCount(page, 3);
		await checkboxLabel(checkbox(1)).click({ modifiers: ['Shift'] });
		await selectedCount(page, 2);
		assert.equal(await page.getByRole('dialog').count(), 0);
	})
);

test('list retains the range across row controls and React Aria keyboard navigation', { skip }, async () =>
	withGallery('list', async page => {
		const checkbox = index =>
			page
				.getByRole('row')
				.filter({ has: page.getByRole('button', { name: `Preview Gallery file ${index}`, exact: true }) })
				.getByRole('checkbox');
		await checkboxLabel(checkbox(0)).click();
		await selectedCount(page, 1);
		await page.getByRole('button', { name: 'Preview Gallery file 4', exact: true }).click({ modifiers: ['Shift'] });
		await selectedCount(page, 5);
		await checkbox(2).press('Shift+Space');
		await selectedCount(page, 3);
		await checkboxLabel(checkbox(1)).click({ modifiers: ['Shift'] });
		await selectedCount(page, 2);
		assert.equal(await page.getByRole('dialog').count(), 0);
	})
);

test('list marquee previews rows, adds them to the selection, and clears on a blank click', { skip }, async () =>
	withGallery('list', async page => {
		await page.setViewportSize({ width: 1920, height: 900 });
		const row = index =>
			page.getByRole('row').filter({
				has: page.getByRole('button', { name: `Preview Gallery file ${index}`, exact: true })
			});
		await checkboxLabel(row(0).getByRole('checkbox')).click();
		await selectedCount(page, 1);

		const content = await page.locator('.container').boundingBox();
		const first = await row(1).boundingBox();
		const last = await row(3).boundingBox();
		assert.ok(content && first && last);
		const x = content.x + content.width + 24;
		const y = first.y + first.height / 2;
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(last.x + last.width - 48, last.y + last.height / 2, { steps: 8 });
		await page.locator('[data-marquee]').waitFor();
		await row(3).and(page.locator('[data-selection-preview]')).waitFor();
		assert.equal(await page.locator('tr[data-selection-preview]').count(), 3);
		await selectedCount(page, 1);
		await page.mouse.up();
		await selectedCount(page, 4);
		assert.equal(await page.locator('tr[data-selection-preview]').count(), 0);
		assert.equal(await page.getByRole('dialog').count(), 0);
		await checkBlankClick(page, x, y, 4);
	})
);

test('masonry drag starts in gaps and either outer margin and adds files while scrolling', { skip }, async () =>
	withGallery('masonry', async page => {
		await page.setViewportSize({ width: 1920, height: 800 });
		await selectFirstCard(page);
		await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
		await page.waitForFunction(() => window.scrollY === 0);

		const second = page.getByRole('button', { name: 'Toggle selection for Gallery file 1', exact: true });
		const box = await second.boundingBox();
		assert.ok(box);
		const x = box.x - 4;
		const startY = box.y + 10;
		const endX = box.x + box.width / 2;
		const marquee = page.locator('[data-marquee]');
		await page.mouse.move(x, startY);
		await page.mouse.down();
		await page.mouse.move(endX, startY + 30, { steps: 4 });
		await marquee.waitFor();
		await page.locator('[data-selection-preview]').waitFor();
		await selectedCount(page, 1);
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await marquee.waitFor({ state: 'detached' });
		assert.equal(await page.locator('[data-selection-preview]').count(), 0);

		const pagination = await page.getByRole('navigation', { name: 'Top pagination' }).boundingBox();
		assert.ok(pagination);
		await page.mouse.move(endX - 30, pagination.y + pagination.height / 2);
		await page.mouse.down();
		await page.mouse.move(endX, startY + 30, { steps: 4 });
		await marquee.waitFor();
		await page.locator('[data-selection-preview]').waitFor();
		await page.keyboard.press('Escape');
		await page.mouse.up();

		const content = await page.locator('.container').boundingBox();
		const sidebar = await page.locator('aside').boundingBox();
		assert.ok(content && sidebar);
		const leftMargin = content.x - 24;
		const rightMargin = content.x + content.width + 24;
		assert.ok(leftMargin > 0 && rightMargin < 1920);
		const lastCard = await page.getByRole('button', { name: 'Toggle selection for Gallery file 3' }).boundingBox();
		assert.ok(lastCard);
		await page.mouse.move(rightMargin, startY);
		await page.mouse.down();
		await page.mouse.move(lastCard.x + lastCard.width / 2, startY + 30, { steps: 6 });
		await marquee.waitFor();
		await page.locator('[data-selection-preview]').waitFor();
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await marquee.waitFor({ state: 'detached' });

		await page.mouse.move(sidebar.x + 2, startY);
		await page.mouse.down();
		await page.mouse.move(endX, startY + 30, { steps: 6 });
		await page.mouse.up();
		assert.equal(await marquee.count(), 0);
		await selectedCount(page, 1);

		// The navigation is excluded, but the same horizontal position below it is a drag origin.
		await page.evaluate(() => window.scrollBy({ top: 320, behavior: 'instant' }));
		await page.waitForFunction(() => window.scrollY >= 320);
		const belowSidebar = await page.locator('aside').boundingBox();
		assert.ok(belowSidebar);
		const belowY = belowSidebar.y + belowSidebar.height + 12;
		await page.mouse.move(belowSidebar.x + 2, belowY);
		await page.mouse.down();
		await page.mouse.move(endX, belowY - 96, { steps: 6 });
		await marquee.waitFor();
		await page.locator('[data-selection-preview]').first().waitFor();
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
		await page.waitForFunction(() => window.scrollY === 0);

		await page.mouse.move(leftMargin, startY);
		await page.mouse.down();
		await page.mouse.move(endX, 795, { steps: 8 });
		await page.waitForFunction(() => window.scrollY > 300);
		await page.mouse.up();
		await marquee.waitFor({ state: 'detached' });
		const total = Number.parseInt(await selectionBar(page).locator('[aria-live="polite"]').innerText(), 10);
		assert.ok(total > 3, `expected offscreen selections, got ${total}`);
		assert.equal(await page.getByRole('dialog').count(), 0);
		await selectionBar(page).getByRole('button', { name: 'Actions' }).click();
		await page.getByRole('menuitem', { name: 'Manage folders and tags' }).waitFor();
		await page.getByRole('menuitem', { name: 'Delete files' }).click();
		await page
			.getByText(`Permanently delete ${total} files from all folders and tags?`, { exact: false })
			.waitFor();
		const deletion = page.getByRole('dialog', { name: 'Delete files' });
		await deletion.getByRole('button', { name: 'Cancel' }).click();
		await deletion.waitFor({ state: 'hidden' });
		await checkBlankClick(page, leftMargin, 400, total);
	})
);

test('a reverted draft keeps the selected card mounted and hides stale actions until restored', { skip }, async () =>
	withGallery('masonry', async page => {
		const card = page.locator('[data-library-card]').first();
		await card.locator('input[type=checkbox]').evaluate(input => input.click());
		await selectedCount(page, 1);
		const original = await card.elementHandle();
		const field = page.getByRole('searchbox', { name: 'Search files' });
		await field.fill('draft');
		await page.locator('[inert] [data-library-card]').first().waitFor({ state: 'attached' });
		assert.equal(await selectionBar(page).count(), 0);
		await field.fill('');
		await selectedCount(page, 1);
		assert.ok(await original.evaluate(el => el.isConnected));
		await field.fill('Gallery');
		await page.waitForURL(url => url.searchParams.get('search') === 'Gallery');
		await selectionBar(page).waitFor({ state: 'hidden' });
	})
);

for (const manager of [false, true]) {
	test(`IP ban preview keeps file management separate (canManageFiles=${manager})`, { skip }, async () =>
		withGallery('masonry', async page => {
			await fetch(`${fixtureURL}/__fixture?statisticsAllowed=${manager}`, { method: 'POST' });
			await page.goto(`${baseURL}/admin/bans/ban`);
			const card = page.getByRole('link', { name: /Preview Gallery file 1/ }).first();
			await card.waitFor();
			assert.equal(await page.getByPlaceholder('Search...', { exact: true }).count(), 0);
			assert.equal(await page.getByRole('checkbox', { name: /Select Gallery file 1/ }).count(), Number(manager));
			await card.click();
			await page.getByRole('dialog', { name: 'gallery-1.webp' }).waitFor();
		})
	);
}

test('a metadata refresh keeps the closed preview card mounted and centered', { skip }, async () =>
	withGallery(
		'masonry',
		async page => {
			await page.addInitScript(() => {
				window.EventSource = class extends EventSource {
					constructor(...args) {
						super(...args);
						window.libraryEvents = this;
					}
				};
			});
			await page.reload();
			await page.waitForFunction(() => window.libraryEvents?.readyState === EventSource.OPEN);
			await page.evaluate(() => window.scrollTo(0, 1900));
			const preview = page.getByRole('link', { name: /^Preview Gallery file 29\b/ }).first();
			await preview.click();
			const dialog = page.getByRole('dialog', { name: 'gallery-29.webp' });
			await dialog.waitFor();
			await page.keyboard.press('Escape');
			await dialog.waitFor({ state: 'hidden' });
			// Masonic follows dynamic cell positions for 400 ms after centering.
			await page.waitForTimeout(500);
			const top = await page.evaluate(() => window.scrollY);
			assert.ok(top > 500);
			const card = await preview.elementHandle();
			await page.route('**/api/v1/search?*', async route => {
				const response = await route.fetch();
				const data = await response.json();
				for (const file of data.results) file.thumbnailVersion = 'changed';
				await route.fulfill({ json: data });
			});
			await page.evaluate(() =>
				window.libraryEvents.dispatchEvent(new MessageEvent('file.postProcessing.completed'))
			);
			await page.locator('img[src*="gallery-29.webp?v=changed"]').first().waitFor({ state: 'attached' });
			await page.evaluate(
				() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
			);
			assert.ok(await card.evaluate(node => node.isConnected));
			assert.equal(await page.evaluate(() => window.scrollY), top);
		},
		{ viewport: { width: 1050, height: 620 } }
	)
);

test('stationary list drags rest between scroll and layout changes', { skip }, async () =>
	withGallery('list', async page => {
		await page.setViewportSize({ width: 1920, height: 900 });
		const content = await page.locator('.container').boundingBox();
		const row = await page.locator('tr[data-marquee-item]').first().boundingBox();
		const y = row.y + row.height / 2;
		await page.mouse.move(content.x + content.width + 24, y);
		await page.mouse.down();
		await page.mouse.move(row.x + row.width - 48, y + row.height);
		const previews = page.locator('tr[data-selection-preview]');
		await previews.nth(1).waitFor();
		const reads = await page.evaluate(async () => {
			const first = document.querySelector('tr[data-marquee-item]');
			const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
			await frame();
			await frame();
			let count = 0;
			const rect = first.getBoundingClientRect.bind(first);
			first.getBoundingClientRect = () => {
				count++;
				return rect();
			};
			for (let i = 0; i < 5; i++) await frame();
			first.getBoundingClientRect = rect;
			return count;
		});
		assert.equal(reads, 0);
		await page.evaluate(height => window.scrollBy(0, height * 2), row.height);
		await previews.nth(3).waitFor();
		await page
			.locator('tr[data-marquee-item]')
			.first()
			.evaluate(element => {
				element.style.height = '300px';
			});
		await previews.nth(1).waitFor({ state: 'detached' });
		await page.mouse.up();
		await selectedCount(page, 1);
	})
);

test('Compare opens a public, draggable comparison without a session', { skip }, async () =>
	withGallery('list', async page => {
		for (const index of [1, 5]) {
			const row = page
				.getByRole('row')
				.filter({ has: page.getByRole('button', { name: `Preview Gallery file ${index}`, exact: true }) });
			await checkboxLabel(row.getByRole('checkbox')).click();
		}
		await selectionBar(page).getByRole('button', { name: 'Actions', exact: true }).click();
		const popup = page.waitForEvent('popup');
		await page.getByRole('menuitem', { name: 'Compare', exact: true }).click();
		const tab = await popup;
		await tab.waitForURL('**/compare?*');
		const url = tab.url();
		assert.equal(url, `${baseURL}/compare?first=gallery-1.webp&second=gallery-5.webp`);
		await tab.close();
		const guest = await page
			.context()
			.browser()
			.newPage({ viewport: { width: 390, height: 720 }, hasTouch: true });
		guest.setDefaultTimeout(8000);
		await guest.route(/\/gallery-(1|5)\.webp$/, route =>
			route.fulfill({ path: 'tests/fixtures/gallery-thumbnail.webp' })
		);
		await guest.goto(url);
		const slider = guest.getByRole('slider', { name: 'Comparison divider' });
		await slider.waitFor();
		await guest.getByRole('status').waitFor({ state: 'hidden' });
		await slider.press('Home');
		assert.equal(await slider.inputValue(), '0');
		await guest.getByRole('button', { name: 'Show top and bottom' }).tap();
		const box = await slider.boundingBox();
		await slider.tap({ position: { x: 100, y: box.height * 0.75 } });
		assert.ok(Math.abs(Number(await slider.inputValue()) - 75) < 2);
		await guest.getByRole('button', { name: 'Swap sides' }).tap();
		await guest.getByText('Top · gallery-5.webp').waitFor();
		await guest.getByRole('button', { name: 'Center divider' }).tap();
		assert.equal(await slider.inputValue(), '50');
		await guest.close();
	})
);
