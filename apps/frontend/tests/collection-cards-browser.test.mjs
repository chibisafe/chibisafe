import assert from 'node:assert/strict';
import { test } from 'node:test';

// Run against the isolated navigation fixture and a production frontend.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'collection cards share upload selection styles and preserve hover and focus through interaction',
	{ skip: !baseURL || !playwrightModule, timeout: 30_000 },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
			await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const page = await context.newPage();
			page.setDefaultTimeout(5000);
			await page.route('**/api/v1/tags/collection', route =>
				route.fulfill({ json: { uuid: 'collection', name: 'Inspiration', parents: [], children: [] } })
			);
			let checkboxStyle;
			let selectionRing;
			for (const kind of ['uploads', 'folders', 'tags']) {
				await page.goto(`${baseURL}/${kind}`);
				const card = page.locator('[data-library-card]').first();
				await card.hover();
				const checkbox = card.getByRole('checkbox');
				await page.waitForTimeout(300);
				const surface = await checkbox.evaluate(input => {
					const style = getComputedStyle(input.closest('label'));
					return {
						background: style.backgroundColor,
						shadow: style.boxShadow,
						radius: style.borderRadius,
						width: style.width
					};
				});
				if (checkboxStyle) assert.deepEqual(surface, checkboxStyle, `${kind}: shared checkbox surface`);
				checkboxStyle = surface;
				const originalCard = await card.elementHandle();
				const settings = card.getByRole('button', { name: 'Settings', exact: true });
				const before =
					kind === 'uploads' ? null : await settings.evaluate(el => getComputedStyle(el).translate);
				for (const selected of [true, false, true]) {
					await card.locator('label.ui-checkbox').click();
					assert.equal(await checkbox.isChecked(), selected);
					assert.equal(
						await originalCard.evaluate(el => el.isConnected),
						true,
						`${kind}: selection must not remount the card`
					);
					if (kind !== 'uploads') {
						assert.equal(
							await settings.evaluate(el => getComputedStyle(el).translate),
							before,
							`${kind}: selection must not reset hover`
						);
						assert.equal(
							await settings.evaluate(el => el.getAnimations().length),
							0,
							`${kind}: settings animation must not restart`
						);
						const style = await card.locator(':scope > div').evaluate(el => {
							const css = getComputedStyle(el);
							return {
								scale: css.scale,
								transform: css.transform,
								border: css.borderTopWidth,
								outline: css.outlineWidth
							};
						});
						assert.deepEqual(style, { scale: 'none', transform: 'none', border: '0px', outline: '0px' });
					}
				}
				const ring = await card.evaluate(el => getComputedStyle(el).getPropertyValue('--tw-ring-shadow'));
				if (selectionRing) assert.equal(ring, selectionRing, `${kind}: shared selected ring`);
				selectionRing = ring;
				await card.locator('label.ui-checkbox').click();
				assert.equal(await checkbox.isChecked(), false);
				if (kind !== 'uploads') {
					await settings.click();
					await page.getByRole('dialog').waitFor();
					await page.getByRole('button', { name: 'Cancel', exact: true }).click();
					await page.mouse.move(1400, 20);
					await page.getByRole('dialog').waitFor({ state: 'hidden' });
					await page.waitForTimeout(300);
					assert.equal(await settings.evaluate(el => getComputedStyle(el).opacity), '0');
					await page.keyboard.press('Tab');
					await settings.focus();
					await page.waitForTimeout(300);
					assert.equal(await settings.evaluate(el => getComputedStyle(el).opacity), '1');
					await page.keyboard.press('Enter');
					await page.getByRole('dialog').waitFor();
					await page.keyboard.press('Escape');
					await page.getByRole('dialog').waitFor({ state: 'hidden' });
					await page.waitForTimeout(300);
					assert.equal(await settings.evaluate(el => getComputedStyle(el).opacity), '1');
				}
			}
			await context.close();
			const touch = await browser.newContext({
				viewport: { width: 390, height: 844 },
				isMobile: true,
				hasTouch: true
			});
			await touch.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
			const mobilePage = await touch.newPage();
			for (const kind of ['folders', 'tags']) {
				await mobilePage.goto(`${baseURL}/${kind}`);
				const card = mobilePage.locator('[data-library-card]').first();
				await card.waitFor();
				const state = await card.getByRole('checkbox').evaluate(input => {
					const style = getComputedStyle(input.closest('label'));
					return { opacity: style.opacity, width: style.width, height: style.height };
				});
				assert.deepEqual(state, { opacity: '1', width: '44px', height: '44px' });
				assert.equal(
					await card
						.getByRole('button', { name: 'Settings', exact: true })
						.evaluate(el => getComputedStyle(el).opacity),
					'1'
				);
				const link = card.getByRole('link', { name: /^Open / });
				await link.waitFor();
				await card.locator('label.ui-checkbox').tap();
				await card.getByRole('button', { name: /^Toggle selection for / }).tap();
				await link.waitFor();
				assert.equal(await card.getByRole('checkbox').isChecked(), false);
			}
		} finally {
			await browser.close();
		}
	}
);

const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
test(
	'video tag covers wait for intent and retain the still and size on preview failure',
	{ skip: !baseURL || !fixtureURL || !playwrightModule },
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		try {
			await fetch(`${fixtureURL}/__fixture?thumbnailFiles=true`, { method: 'POST' });
			for (const mode of ['hover', 'focus', 'touch']) {
				const context = await browser.newContext({ hasTouch: mode === 'touch' });
				await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
				const page = await context.newPage();
				page.setDefaultTimeout(5000);
				let requests = 0;
				await page.route(/\.webm(\?|$)/, route => {
					requests++;
					return route.abort();
				});
				await page.goto(`${baseURL}/tags`);
				const card = page.locator('[data-library-card]').first();
				await card.locator('img[src]').waitFor();
				const height = (await card.boundingBox()).height;
				assert.ok(height >= 224);
				assert.equal(requests, 0);
				if (mode === 'hover') await card.hover();
				if (mode === 'focus') {
					await page.keyboard.press('Tab');
					await card.getByRole('link').focus();
				}
				if (mode === 'touch') await card.locator('label.ui-checkbox').tap();
				else await card.locator('video[src]').waitFor({ state: 'attached' });
				await page.waitForTimeout(200);
				assert.equal(requests, mode === 'touch' ? 0 : 1);
				assert.ok(await card.locator('img').isVisible());
				assert.equal((await card.boundingBox()).height, height);
				await context.close();
			}
		} finally {
			await browser.close();
			await fetch(`${fixtureURL}/__fixture`, { method: 'POST' });
		}
	}
);
