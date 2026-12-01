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
