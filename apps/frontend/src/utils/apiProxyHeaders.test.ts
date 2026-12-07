import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiProxyHeaders } from './apiProxyHeaders.server';

const url = 'https://website.test/api/v1/upload';

test('same-origin and native clients retain cookies without forwarding Origin', () => {
	for (const origin of ['', 'https://website.test']) {
		const headers = apiProxyHeaders(
			new Request(url, {
				headers: { ...(origin ? { Origin: origin } : {}), Cookie: 'files.session_token=fixture' }
			})
		);
		assert.ok(headers instanceof Headers);
		assert.equal(headers.get('cookie'), 'files.session_token=fixture');
		assert.equal(headers.get('origin'), null);
	}
});

test('foreign-origin API-key clients keep CORS headers but cannot use ambient cookies', () => {
	for (const origin of ['https://danbooru.donmai.us', 'chrome-extension://fixture', 'null']) {
		const headers = apiProxyHeaders(
			new Request(url, {
				method: 'POST',
				headers: { Origin: origin, 'X-API-Key': 'fixture-key', Cookie: 'files.session_token=admin' }
			})
		);
		assert.ok(headers instanceof Headers);
		assert.equal(headers.get('origin'), origin);
		assert.equal(headers.get('x-api-key'), 'fixture-key');
		assert.equal(headers.get('cookie'), null);
	}
});

test('foreign-origin cookie requests and preflights without an API key remain blocked', () => {
	for (const method of ['POST', 'OPTIONS']) {
		const response = apiProxyHeaders(
			new Request(url, {
				method,
				headers: {
					Origin: 'https://foreign.test',
					Cookie: 'files.session_token=admin',
					'X-API-Key': ' ',
					'Access-Control-Request-Method': 'POST',
					'Access-Control-Request-Headers': 'content-type, not-x-api-key'
				}
			})
		);
		assert.ok(response instanceof Response);
		assert.equal(response.status, 403);
	}
});

test('API-key preflights retain requested headers for backend CORS validation', () => {
	const headers = apiProxyHeaders(
		new Request(url, {
			method: 'OPTIONS',
			headers: {
				Origin: 'https://foreign.test',
				Cookie: 'files.session_token=admin',
				'Access-Control-Request-Method': 'POST',
				'Access-Control-Request-Headers': 'Content-Type, X-API-Key, Chibi-Folder-Uuid'
			}
		})
	);
	assert.ok(headers instanceof Headers);
	assert.equal(headers.get('cookie'), null);
	assert.equal(headers.get('origin'), 'https://foreign.test');
	assert.match(headers.get('access-control-request-headers') ?? '', /X-API-Key/);
});

test('sensitive account guards remain restricted to same-origin clients', () => {
	for (const path of ['/api/v1/auth/impersonate', '/api/v1/users/me/api-keys']) {
		const response = apiProxyHeaders(
			new Request(`https://website.test${path}`, {
				headers: { Origin: 'https://foreign.test', 'X-API-Key': 'fixture', Cookie: 'files.session_token=admin' }
			})
		);
		assert.ok(response instanceof Response);
		assert.equal(response.status, 403);
	}
});

test('MCP requests and preflights retain their origin without forwarding browser cookies', () => {
	for (const method of ['POST', 'OPTIONS']) {
		const headers = apiProxyHeaders(
			new Request('https://website.test/api/mcp', {
				method,
				headers: {
					Origin: 'https://chatgpt.com',
					Authorization: 'Bearer fixture',
					Cookie: 'files.session_token=admin',
					'Access-Control-Request-Method': 'POST'
				}
			})
		);
		assert.ok(headers instanceof Headers);
		assert.equal(headers.get('origin'), 'https://chatgpt.com');
		assert.equal(headers.get('authorization'), 'Bearer fixture');
		assert.equal(headers.get('cookie'), null);
	}
});
