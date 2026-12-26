import assert from 'node:assert/strict';
import { test } from 'node:test';
import { secureResponse } from './securityHeaders.server';

test('active media is sandboxed without changing streaming, range or backend quarantine caching', async () => {
	for (const pathname of ['/api/media/fixture.svg', '/fixture.svg', '/thumbnails/fixture.webp', '/fixture.html']) {
		const upstream = new Response('<svg>fixture</svg>', {
			status: 206,
			headers: {
				'Content-Type': 'image/svg+xml',
				'Content-Range': 'bytes 0-17/18',
				'Cache-Control': 'public, no-cache, must-revalidate',
				'Content-Security-Policy': "script-src 'unsafe-inline'"
			}
		});
		const response = secureResponse(new Request(`https://frontend.test${pathname}`), upstream);
		assert.equal(response.status, 206);
		assert.equal(response.headers.get('content-range'), 'bytes 0-17/18');
		assert.equal(response.headers.get('cache-control'), 'public, no-cache, must-revalidate');
		assert.match(response.headers.get('content-security-policy') ?? '', /^sandbox; default-src 'none'/);
		assert.equal(response.headers.get('x-frame-options'), 'DENY');
		assert.equal(await response.text(), '<svg>fixture</svg>');
	}
});

test('percent-encoded spellings of the media path are still sandboxed', () => {
	for (const pathname of [
		'/api/%6Dedia/fixture.html',
		'/api/%6d%65%64%69%61/fixture.html',
		'/%61pi/media/fixture.html',
		'/api%2Fmedia/fixture.html',
		'/api/media%2Ffixture.html'
	]) {
		const response = secureResponse(
			new Request(`https://frontend.test${pathname}`),
			new Response('<script>document.title="unsafe"</script>', {
				headers: { 'Content-Type': 'text/html; charset=utf-8' }
			})
		);
		assert.match(response.headers.get('content-security-policy') ?? '', /^sandbox; default-src 'none'/, pathname);
		assert.equal(response.headers.get('x-frame-options'), 'DENY');
		assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
	}
});

test('native audio and video retain their origin, streaming headers and upstream disposition', async () => {
	for (const contentType of [
		'video/mp4',
		'video/webm',
		'video/ogg',
		'audio/mpeg',
		'audio/ogg',
		'VIDEO/MP4; codecs=avc1'
	]) {
		for (const pathname of ['/fixture.mp4', '/api/media/fixture.mp4', '/thumbnails/fixture.webm']) {
			const upstream = new Response('media', {
				status: 206,
				headers: {
					'Content-Type': contentType,
					'Content-Range': 'bytes 0-4/100',
					'Content-Length': '5',
					'Accept-Ranges': 'bytes',
					'Cache-Control': 'public, no-cache, must-revalidate',
					ETag: '"media"',
					'Content-Disposition': 'inline; filename="fixture.mp4"',
					'Content-Security-Policy': 'sandbox'
				}
			});
			const response = secureResponse(new Request(`https://frontend.test${pathname}`), upstream);
			assert.equal(response.body, upstream.body);
			assert.equal(response.status, 206);
			for (const name of [
				'content-type',
				'content-range',
				'content-length',
				'accept-ranges',
				'cache-control',
				'etag',
				'content-disposition'
			])
				assert.equal(response.headers.get(name), upstream.headers.get(name));
			const policy = response.headers.get('content-security-policy') ?? '';
			assert.doesNotMatch(policy, /sandbox/);
			assert.match(policy, /default-src 'none'/);
			assert.match(policy, /media-src 'self' blob:/);
			assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
			assert.equal(response.headers.get('x-frame-options'), 'DENY');
			assert.equal(await response.text(), 'media');
		}
	}
});

test('media sandbox exemptions use the actual MIME type, including errors and missing types', () => {
	for (const contentType of [undefined, 'text/html', 'image/svg+xml', 'application/octet-stream', 'video/unknown']) {
		for (const status of [200, 206, 404]) {
			const headers = new Headers(contentType ? { 'Content-Type': contentType } : undefined);
			const response = secureResponse(
				new Request('https://frontend.test/video.mp4'),
				new Response(null, { status, headers })
			);
			assert.match(response.headers.get('content-security-policy') ?? '', /^sandbox;/);
			assert.equal(response.status, status);
			assert.equal(response.body, null);
		}
	}
});

test('PDF responses permit only same-origin framing and preserve streaming and range metadata', () => {
	for (const contentType of ['application/pdf', 'APPLICATION/PDF; version=1.7']) {
		for (const status of [200, 206, 304]) {
			const upstream = new Response(status === 304 ? null : '%PDF-1.7', {
				status,
				headers: {
					'Content-Type': contentType,
					'Content-Range': 'bytes 0-7/100',
					'Cache-Control': 'public, no-cache, must-revalidate',
					ETag: '"pdf"',
					'Content-Security-Policy': 'sandbox',
					'X-Frame-Options': 'DENY'
				}
			});
			const response = secureResponse(
				new Request('https://frontend.test/api/media/file.bin?preview=pdf'),
				upstream
			);
			assert.equal(response.status, status);
			assert.equal(response.body, upstream.body);
			const policy = response.headers.get('content-security-policy') ?? '';
			assert.doesNotMatch(policy, /sandbox/);
			assert.match(policy, /default-src 'none'/);
			assert.match(policy, /frame-ancestors 'self'/);
			assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
			assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
			for (const name of ['content-type', 'content-range', 'cache-control', 'etag'])
				assert.equal(response.headers.get(name), upstream.headers.get(name));
		}
	}
});

test('PDF filenames and preview parameters cannot exempt active content or error responses', () => {
	for (const contentType of ['text/html', 'image/svg+xml', 'application/octet-stream', '']) {
		const response = secureResponse(
			new Request('https://frontend.test/api/media/file.pdf?preview=pdf'),
			new Response(null, { headers: contentType ? { 'Content-Type': contentType } : {} })
		);
		assert.match(response.headers.get('content-security-policy') ?? '', /^sandbox;/);
		assert.equal(response.headers.get('x-frame-options'), 'DENY');
	}
	const error = secureResponse(
		new Request('https://frontend.test/api/media/file.pdf?preview=pdf'),
		new Response(null, { status: 404, headers: { 'Content-Type': 'application/pdf' } })
	);
	assert.match(error.headers.get('content-security-policy') ?? '', /^sandbox;/);
	assert.equal(error.headers.get('x-frame-options'), 'DENY');
});

test('typeless 304 responses retain the cached media policy instead of reinstating an upstream sandbox', () => {
	for (const pathname of ['/video.mp4', '/api/media/video.mp4', '/active.html', '/api/media/file.bin?preview=pdf']) {
		const response = secureResponse(
			new Request(`https://frontend.test${pathname}`),
			new Response(null, {
				status: 304,
				headers: { ETag: '"fixture"', 'Content-Security-Policy': 'sandbox', 'X-Frame-Options': 'DENY' }
			})
		);
		assert.equal(response.status, 304);
		assert.equal(response.headers.get('content-security-policy'), null);
		assert.equal(response.headers.get('x-frame-options'), null);
		assert.equal(response.headers.get('etag'), '"fixture"');
	}
});

test('SSR and server-function responses cannot be shared-cached while static assets remain cacheable', () => {
	for (const [path, type] of [
		['/uploads', 'text/html'],
		['/_serverFn/fixture', 'application/json']
	]) {
		const response = secureResponse(
			new Request(`https://frontend.test${path}`),
			new Response('fixture', {
				headers: {
					'Content-Type': type,
					'Cache-Control': 'public, max-age=3600',
					'Set-Cookie': 'fixture=cookie; HttpOnly'
				}
			})
		);
		assert.equal(response.headers.get('cache-control'), 'private, no-store');
		assert.equal(response.headers.get('set-cookie'), 'fixture=cookie; HttpOnly');
		if (type === 'text/html')
			assert.match(response.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
	}
	const asset = new Response('fixture', {
		headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'public, max-age=31536000, immutable' }
	});
	const protectedAsset = secureResponse(new Request('https://frontend.test/assets/app.js'), asset);
	assert.equal(protectedAsset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
	assert.match(protectedAsset.headers.get('x-robots-tag') ?? '', /noindex/);
});

test('only successful homepage and public share responses may be indexed', () => {
	for (const pathname of ['/', '/share/link']) {
		const response = secureResponse(new Request(`https://frontend.test${pathname}`), new Response('fixture'));
		assert.equal(response.headers.get('x-robots-tag'), 'index, follow, noarchive');
		const missing = secureResponse(
			new Request(`https://frontend.test${pathname}`),
			new Response('missing', { status: 404 })
		);
		assert.match(missing.headers.get('x-robots-tag') ?? '', /noindex/);
	}
	for (const pathname of [
		'/api/media/photo.jpg',
		'/api/media/thumbnails/video.webp',
		'/api/v1/files',
		'/auth/login',
		'/admin/users',
		'/_serverFn/test'
	]) {
		const response = secureResponse(new Request(`https://frontend.test${pathname}`), new Response('fixture'));
		assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/);
		assert.equal(response.headers.get('content-signal'), 'ai-train=no, ai-input=no');
	}
});

test('proxied consent HTML keeps its upstream script and form restrictions', () => {
	const policy = "default-src 'none'; form-action 'self'";
	const upstream = new Response('Consent', {
		headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': policy }
	});
	const result = secureResponse(new Request('https://frontend.test/oauth/authorize'), upstream);
	assert.ok(result.headers.get('Content-Security-Policy')?.split(',').includes(policy));
	assert.match(result.headers.get('Content-Security-Policy') ?? '', /frame-ancestors 'none'/);
});
