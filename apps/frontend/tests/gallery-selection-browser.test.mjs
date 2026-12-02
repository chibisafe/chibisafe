import assert from 'node:assert/strict';
import { test } from 'node:test';

const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const skip = !baseURL || !fixtureURL || !playwrightModule;

async function withGallery(view, run) {
	const { chromium } = await import(playwrightModule);
	const browser = await chromium.launch();
	try {
		await fetch(`${fixtureURL}/__fixture?count=50&thumbnailFiles=true`, { method: 'POST' });
		const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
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
