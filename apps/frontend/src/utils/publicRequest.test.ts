import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicRequest } from './publicRequest.server';

test('TLS-terminated requests use the configured HTTPS origin without trusting caller scheme headers', async () => {
	const original = new Request('http://internal.test:3000/api/v1/auth/login?example=1', {
		method: 'POST',
		body: 'fixture',
		headers: { Origin: 'https://vault.test', 'X-Forwarded-Host': 'attacker.test' }
	});
	const request = publicRequest(original, 'https://vault.test');
	assert.equal(request.url, 'https://vault.test/api/v1/auth/login?example=1');
	assert.equal(request.headers.get('origin'), 'https://vault.test');
	assert.equal(request.headers.get('host'), 'vault.test');
	assert.equal(await request.text(), 'fixture');
	for (const invalid of [
		'https://vault.test/path',
		'https://user:password@vault.test',
		'ftp://vault.test',
		'https://vault.test?query=1'
	])
		assert.throws(() => publicRequest(new Request('http://internal.test'), invalid));
	const local = new Request('http://localhost/uploads');
	assert.equal(publicRequest(local, ''), local);
});
