import assert from 'node:assert/strict';
import { test } from 'node:test';

// Follow docs/navigation-performance.md: isolated fixture backend and production frontend only.
const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const fixtureURL = process.env.NAVIGATION_FIXTURE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;
const enabled = Boolean(baseURL && fixtureURL && playwrightModule);

async function withGallery(run) {
	const { chromium } = await import(playwrightModule);
	const browser = await chromium.launch();
	try {
		await fetch(`${fixtureURL}/__fixture?count=156&collectionCount=156`, { method: 'POST' });
		const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
		await context.addCookies([{ name: 'files.session_token', value: 'fixture', url: baseURL }]);
		const page = await context.newPage();
		page.setDefaultTimeout(10_000);
		const errors = [];
		page.on('pageerror', error => errors.push(error.message));
		await run(page);
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
	}
}

async function ready(page, number) {
	await page.waitForFunction(expected => {
		const input = document.querySelector('nav[aria-label="Top pagination"] input');
		return input && !input.disabled && input.value === String(expected);
	}, number);
}

const params = page => new URL(page.url()).searchParams;
const top = page => page.getByRole('navigation', { name: 'Top pagination', exact: true });

// All routes must use URL state, including inherited search validation on collection details.
test(
	'gallery pages support direct links, refresh, previous/next and browser history',
	{
		skip: !enabled,
		timeout: 180_000
	},
	async () =>
		withGallery(async page => {
			for (const path of [
				'/uploads',
				'/folders',
				'/tags',
				'/folders/collection',
				'/tags/collection',
				'/admin/files',
				'/admin/quarantine',
				'/share/shared'
			]) {
				await page.goto(`${baseURL}${path}?page=3`);
				await ready(page, 3);
				await page.reload();
				await ready(page, 3);
				await top(page).getByRole('button', { name: 'Previous', exact: true }).click();
				await ready(page, 2);
				assert.equal(params(page).get('page'), '2', path);
				await top(page).getByRole('button', { name: 'Next', exact: true }).click();
				await ready(page, 3);
				await page.goBack();
				await ready(page, 2);
				await page.goForward();
				await ready(page, 3);
				assert.equal(new URL(page.url()).pathname, path);
			}
			const requests = (await (await fetch(`${fixtureURL}/__fixture`)).json()).requests;
			for (const path of [
				'/api/v1/search',
				'/api/v1/folders',
				'/api/v1/tags',
				'/api/v1/files',
				'/api/v1/folders/public/shared/files'
			]) {
				assert.ok(
					requests.some(
						request => request.path === path && new URLSearchParams(request.search).get('offset') === '100'
					),
					path
				);
			}
		})
);

test(
	'filtered page jumps preserve the result set and changing controls resets the page',
	{
		skip: !enabled,
		timeout: 90_000
	},
	async () =>
		withGallery(async page => {
			const initial = `${baseURL}/uploads?page=3&search=sketch&sort=oldest&view=list&type=image&tags=collection&creator=artist&creatorMatch=exact&dateFrom=2026-01-01`;
			await page.goto(initial);
			await ready(page, 3);
			assert.equal(await page.getByRole('searchbox', { name: 'Search files' }).inputValue(), 'sketch');
			assert.equal(
				await page.getByRole('button', { name: 'List view', exact: true }).getAttribute('aria-pressed'),
				'true'
			);
			const original = params(page);
			await top(page)
				.getByRole('textbox', { name: /Page number/ })
				.fill('4');
			await top(page)
				.getByRole('textbox', { name: /Page number/ })
				.press('Enter');
			await ready(page, 4);
			for (const [key, value] of original) if (key !== 'page') assert.equal(params(page).get(key), value, key);
			await page.reload();
			await ready(page, 4);
			assert.equal(
				await page.getByRole('button', { name: 'List view', exact: true }).getAttribute('aria-pressed'),
				'true'
			);
			const requests = (await (await fetch(`${fixtureURL}/__fixture`)).json()).requests;
			const last = requests.filter(request => request.path === '/api/v1/search').at(-1);
			assert.equal(new URLSearchParams(last.search).get('offset'), '150');
			assert.equal(last.body.query, 'sketch');
			assert.equal(last.body.sort, 'oldest');
			assert.equal(last.body.type, 'image');
			assert.equal(last.body.dateFrom, '2026-01-01');
			assert.deepEqual(last.body.tagUuids, ['collection']);
			assert.deepEqual(last.body.sourceCreator, { kind: 'exact', value: 'artist' });
			await page.getByRole('button', { name: 'Clear tag filter', exact: true }).click();
			await ready(page, 1);
			assert.equal(params(page).has('page'), false);
			assert.equal(params(page).has('tags'), false);
			await page.goBack();
			await ready(page, 4);
			assert.equal(params(page).get('tags'), 'collection');
			await page.getByRole('searchbox', { name: 'Search files' }).fill('updated');
			await page.waitForURL(url => url.searchParams.get('search') === 'updated');
			await ready(page, 1);
			assert.equal(params(page).has('page'), false);
			assert.equal(params(page).get('creator'), 'artist');
			await top(page)
				.getByRole('textbox', { name: /Page number/ })
				.fill('3');
			await top(page).getByRole('button', { name: 'Go', exact: true }).click();
			await ready(page, 3);
			await page.getByRole('button', { name: /Sort files:/ }).click();
			await page.getByRole('menuitemradio', { name: 'Newest first', exact: true }).click();
			await ready(page, 1);
			assert.equal(params(page).has('sort'), false);
			await page.getByRole('button', { name: /Remove creator/ }).click();
			await page.waitForURL(url => !url.searchParams.has('creator'));
			assert.equal(params(page).has('creatorMatch'), false);
		})
);

test(
	'page jump bounds, shrinking lists, errors and mobile layout preserve a usable position',
	{
		skip: !enabled,
		timeout: 90_000
	},
	async () =>
		withGallery(async page => {
			await page.goto(`${baseURL}/uploads?page=2`);
			await ready(page, 2);
			for (const value of ['', '0', '-1', '2.5', '5', 'nope']) {
				await top(page)
					.getByRole('textbox', { name: /Page number/ })
					.fill(value);
				assert.equal(await top(page).getByRole('button', { name: 'Go', exact: true }).isDisabled(), true);
				assert.equal(params(page).get('page'), '2');
			}
			await page.goto(`${baseURL}/uploads?page=999`);
			await ready(page, 4);
			assert.equal(params(page).get('page'), '4');
			await page.setViewportSize({ width: 360, height: 800 });
			await page.waitForFunction(() => document.documentElement.scrollWidth <= innerWidth);
			await page.route('**/api/v1/search?*', route =>
				route.fulfill({ status: 500, json: { message: 'Fixture unavailable' } })
			);
			await top(page).getByRole('button', { name: 'Previous', exact: true }).click();
			await page.getByRole('alert').filter({ hasText: 'Unable to load files' }).waitFor();
			assert.equal(params(page).get('page'), '3');
			assert.equal(await top(page).getByRole('button', { name: 'Previous', exact: true }).isDisabled(), true);
			await page.unroute('**/api/v1/search?*');
			await page.getByRole('button', { name: 'Try again', exact: true }).click();
			await ready(page, 3);
			await fetch(`${fixtureURL}/__fixture?count=0`, { method: 'POST' });
			await page.reload();
			await page.waitForURL(url => !url.searchParams.has('page'));
			await page.getByText('No files yet', { exact: true }).waitFor();
			assert.equal(await top(page).getByRole('button', { name: 'Previous', exact: true }).isDisabled(), true);
			assert.equal(await top(page).getByRole('button', { name: 'Next', exact: true }).isDisabled(), true);
		})
);

test(
	'large tag filters load one page, search by substring, page on demand and preserve selected labels',
	{ skip: !enabled },
	async () =>
		withGallery(async page => {
			const tags = Array.from({ length: 2000 }, (_, i) => ({ uuid: `id${i}`, name: `Sample ${i}` }));
			const requests = [];
			await page.route(/\/api\/v1\/tags\?/, route => {
				const params = new URL(route.request().url()).searchParams;
				const term = params.get('query')?.toLowerCase() ?? '';
				const results = tags.filter(tag => tag.name.toLowerCase().includes(term));
				const offset = Number(params.get('offset'));
				requests.push([term, offset]);
				return route.fulfill({
					json: {
						count: results.length,
						results: results.slice(offset, offset + Number(params.get('limit')))
					}
				});
			});
			await page.goto(`${baseURL}/uploads`);
			await page.waitForFunction(
				() => document.querySelector('button[aria-label="Upload files"]')?.disabled === false
			);
			await page.getByRole('button', { name: 'Filter by tags' }).click();
			const input = page.getByRole('combobox', { name: 'Tags' });
			await page.getByRole('button', { name: 'Show tags' }).waitFor();
			await input.fill('Sample 1');
			await page.getByRole('option', { name: 'Load more tags' }).click();
			await page.getByRole('option', { name: 'Sample 1050', exact: true }).waitFor();
			assert.deepEqual(requests, [
				['', 0],
				['sample 1', 0],
				['sample 1', 100]
			]);
			await input.fill('pLe 1999');
			await page.getByRole('option', { name: 'Sample 1999', exact: true }).click();
			await page.waitForURL(url => url.searchParams.get('tags') === 'id1999');
			await page.getByRole('button', { name: 'Remove Sample 1999 from tags' }).waitFor();
			await input.fill('1999');
			await page.getByText('No matching tags.', { exact: true }).waitFor();
			assert.equal(await page.getByRole('option', { name: 'Sample 1999', exact: true }).count(), 0);
		})
);

test('quarantine keeps the correct file row when revisiting cached list pages', { skip: !enabled }, async () =>
	withGallery(async page => {
		const checkPage = async number => {
			await ready(page, number);
			assert.equal(params(page).get('page'), String(number));
			await page.getByRole('button', { name: `Preview page-${number}.txt`, exact: true }).waitFor();
		};
		await page.goto(`${baseURL}/admin/quarantine?page=3`);
		await checkPage(3);
		await top(page).getByRole('button', { name: 'Previous', exact: true }).click();
		await checkPage(2);
		await top(page).getByRole('button', { name: 'Next', exact: true }).click();
		await checkPage(3);
		await page.goBack();
		await checkPage(2);
		await page.goForward();
		await checkPage(3);
	})
);
