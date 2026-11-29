import assert from 'node:assert/strict';
import { test } from 'node:test';

// Run against the dev server to exercise the development-only /style route:
// AUTH_TEST_BASE_URL=http://localhost:24424 pnpm exec node --import=tsx --test tests/navigation-auth.test.mjs
const baseURL = process.env.AUTH_TEST_BASE_URL;

async function requestPage(path) {
	let destination = path;
	for (let redirects = 0; redirects < 5; redirects++) {
		const response = await fetch(new URL(destination, baseURL), { redirect: 'manual' });
		const location = response.headers.get('location');
		if (!location || new URL(location, baseURL).pathname === '/auth/login') return response;
		// Router search validation can canonicalize a URL before running guards.
		await response.body?.cancel();
		destination = location;
	}
	throw new Error('Too many redirects');
}

test('signed-out navigation redirects before rendering dashboard controls', { skip: !baseURL }, async () => {
	for (const path of ['/style', '/style?settings=site', '/uploads', '/account', '/admin/users']) {
		const response = await requestPage(path);
		assert.ok([302, 307].includes(response.status));
		const login = new URL(response.headers.get('location'), baseURL);
		assert.equal(login.pathname, '/auth/login');
		const destination = new URL(login.searchParams.get('redirect_url'), baseURL);
		assert.equal(destination.pathname, new URL(path, baseURL).pathname);
		if (path.includes('settings=')) assert.equal(destination.searchParams.get('settings'), 'site');
		assert.ok(!(await response.text()).includes('Dashboard navigation'));
	}
});

test(
	'signed-out public pages render without dashboard navigation or account settings',
	{ skip: !baseURL },
	async () => {
		for (const path of ['/', '/?settings=site', '/share/test', '/share/test?settings=site']) {
			const response = await requestPage(path);
			assert.equal(response.status, 200);
			const html = await response.text();
			assert.ok(!html.includes('Dashboard navigation'));
			assert.ok(!html.includes('Dashboard sections'));
			assert.ok(!html.includes('Account settings'));
		}
	}
);
