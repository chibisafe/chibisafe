import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanitizeRedirectPath } from '../src/utils/auth.ts';

test('keeps local routes and query strings after login', () => {
	assert.equal(sanitizeRedirectPath('/folders/abc?sort=new'), '/folders/abc?sort=new');
});

test('rejects external and authentication loop redirects', () => {
	for (const path of ['https://example.com', '//example.com', '/\\example.com', '/auth/login', '/auth/logout']) {
		assert.equal(sanitizeRedirectPath(path), '/uploads');
	}
});

test('canonicalization cannot create an external redirect or authentication loop', () => {
	for (const path of [
		'/.//attacker.example/path',
		'/foo/..//attacker.example/path',
		'/%2e//attacker.example/path',
		'/%2f%2fattacker.example/path',
		'/%5cattacker.example/path',
		'/\t/attacker.example/path',
		'/Auth/login',
		'/%61uth/login',
		'/auth',
		'/broken%'
	])
		assert.equal(sanitizeRedirectPath(path), '/uploads');
	for (const path of ['/uploads?sort=new', '/folders/example?settings=storage', '/a/../tags', '/']) {
		const sanitized = sanitizeRedirectPath(path);
		assert.equal(new URL(sanitized, 'https://frontend.test').origin, 'https://frontend.test');
		assert.equal(sanitizeRedirectPath(sanitized), sanitized);
	}
});

const baseURL = process.env.NAVIGATION_TEST_BASE_URL;
const playwrightModule = process.env.NAVIGATION_PLAYWRIGHT_MODULE;

test(
	'login cannot submit a native POST while the client scripts load',
	{
		skip: !baseURL || !playwrightModule,
		timeout: 30000
	},
	async () => {
		const { chromium } = await import(playwrightModule);
		const browser = await chromium.launch();
		const scripts = Promise.withResolvers();
		try {
			const page = await browser.newPage();
			page.setDefaultTimeout(10000);
			const posts = [];
			page.on('request', request => {
				if (request.method() === 'POST' && request.isNavigationRequest()) posts.push(request.url());
			});
			await page.route('**/*', async route => {
				if (route.request().resourceType() === 'script') await scripts.promise;
				await route.continue();
			});
			await page.goto(`${baseURL}/auth/login`, { waitUntil: 'commit' });
			const submit = page.locator('form button[type="submit"]');
			await submit.waitFor();
			assert.ok(await submit.isDisabled());
			await page.locator('[name=username]').fill('preview');
			await page.locator('[name=password]').fill('example');
			await page.locator('[name=password]').press('Enter');
			scripts.resolve();
			await page.getByRole('button', { name: 'Login', exact: true }).and(page.locator(':enabled')).waitFor();
			assert.deepEqual(posts, []);
		} finally {
			scripts.resolve();
			await browser.close();
		}
	}
);
