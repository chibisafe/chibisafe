import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	applyRotatedSessionCookies,
	backendRequestHeaders,
	recordSessionCookie,
	resolveClientIP,
	rotatedSessionCookie,
	withServerRequestContext
} from './serverRequestContext.server';

function requestFrom(peer: string, forwarded = '203.0.113.9') {
	const request = new Request('https://frontend.test/uploads', {
		headers: {
			'X-Forwarded-For': forwarded,
			'X-Chibisafe-Client-IP': '203.0.113.99',
			'User-Agent': 'fixture-browser'
		}
	});
	Object.defineProperty(request, 'ip', { value: peer });
	return request;
}

test('forwarding chains are ignored without explicit trust and counted from the right with trusted hops', () => {
	assert.equal(resolveClientIP(requestFrom('198.51.100.2')), '198.51.100.2');
	assert.equal(resolveClientIP(requestFrom('127.0.0.1'), 1), '203.0.113.9');
	assert.equal(resolveClientIP(requestFrom('127.0.0.1', '203.0.113.9, 192.0.2.1'), 1), '192.0.2.1');
	assert.equal(resolveClientIP(requestFrom('127.0.0.1', '203.0.113.9, 192.0.2.1, 10.0.0.1'), 2), '192.0.2.1');
	assert.equal(resolveClientIP(requestFrom('127.0.0.1', 'invalid'), 1), '127.0.0.1');
	assert.equal(resolveClientIP(requestFrom('127.0.0.1'), 2), '127.0.0.1');
	assert.equal(resolveClientIP(new Request('https://frontend.test')), undefined);
	assert.equal(
		resolveClientIP(new Request('https://frontend.test', { headers: { 'X-Forwarded-For': '203.0.113.9' } }), 1),
		undefined
	);
	for (const hops of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
		assert.throws(() => resolveClientIP(requestFrom('127.0.0.1'), hops));
});

test('outbound requests discard spoofed forwarding headers and preserve the actual client context', () => {
	withServerRequestContext(requestFrom('198.51.100.2'), () => {
		const headers = backendRequestHeaders(
			new Headers({
				'X-Forwarded-For': 'attacker',
				'X-Real-IP': 'attacker',
				Forwarded: 'for=attacker',
				'X-Chibisafe-Client-IP': 'attacker',
				'X-Forwarded-Host': 'attacker',
				Cookie: 'session=fixture'
			})
		);
		assert.equal(headers.get('x-forwarded-for'), '198.51.100.2');
		assert.equal(headers.get('user-agent'), 'fixture-browser');
		for (const name of ['x-real-ip', 'forwarded', 'x-chibisafe-client-ip', 'x-forwarded-host'])
			assert.equal(headers.get(name), null);
		assert.equal(headers.get('cookie'), 'session=fixture');
	});
});

test('overlapping requests keep rotated session cookies and client attribution isolated', async () => {
	await Promise.all(
		['198.51.100.2', '198.51.100.3'].map(async peer => {
			await withServerRequestContext(requestFrom(peer), async () => {
				recordSessionCookie('files.session_token', peer);
				await new Promise(resolve => setTimeout(resolve, 5));
				assert.equal(rotatedSessionCookie('files.session_token'), peer);
				assert.equal(backendRequestHeaders().get('x-forwarded-for'), peer);
				const headers = new Headers({ Cookie: 'files.session_token=old; other=preserved' });
				applyRotatedSessionCookies(headers);
				assert.equal(headers.get('cookie'), `other=preserved; files.session_token=${peer}`);
				recordSessionCookie('files.session_token', '');
				applyRotatedSessionCookies(headers);
				assert.equal(headers.get('cookie'), 'other=preserved');
			});
		})
	);
	assert.equal(rotatedSessionCookie('files.session_token'), undefined);
});
