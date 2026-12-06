import assert from 'node:assert/strict';
import { once } from 'node:events';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import { test } from 'node:test';
import { apiProxyHeaders } from '@/utils/apiProxyHeaders.server';
import { publicMediaTarget, thumbnailURL } from '@/utils/publicMedia';
import { recordSessionCookie, withServerRequestContext } from '@/utils/serverRequestContext.server';
import { proxyBackend } from './backendProxy.server';

async function withBackend(
	handle: (request: IncomingMessage, response: ServerResponse) => void,
	run: () => Promise<void>
) {
	const server = createServer(handle);
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert.ok(address && typeof address !== 'string');
	const previous = process.env.BASE_API_URL;
	process.env.BASE_API_URL = `http://127.0.0.1:${address.port}`;
	try {
		await run();
	} finally {
		if (previous === undefined) Reflect.deleteProperty(process.env, 'BASE_API_URL');
		else process.env.BASE_API_URL = previous;
		await new Promise<void>((resolve, reject) => {
			server.close(error => (error ? reject(error) : resolve()));
			server.closeAllConnections();
		});
	}
}

test('clean media paths exclude storage internals, nested originals, and encoded filename tricks', () => {
	for (const path of [
		'/quarantine/secret.jpg',
		'/tmp/chunk',
		'/thumbnails/example.jpg',
		'/folder/file.jpg',
		'/%2eenv',
		'/.env',
		'/example%2Fsecret.jpg'
	])
		assert.equal(publicMediaTarget(path), undefined, path);
	assert.equal(publicMediaTarget('/Qq84XeD89gO.jpg'), '/api/media/Qq84XeD89gO.jpg');
	assert.equal(publicMediaTarget('/thumbnails/example.webm'), '/api/media/thumbnails/example.webm');
});

test('WebP and WebM thumbnails share clean media URLs and preserve their version', () => {
	const cover = { identifier: 'cover', thumbnailVersion: 'new&version' };
	assert.equal(thumbnailURL(cover), '/thumbnails/cover.webp?v=new%26version');
	assert.equal(thumbnailURL({ ...cover, thumbnailVersion: null }), '/thumbnails/cover.webp');
	assert.equal(
		thumbnailURL(cover, 'webm', 'https://cdn.test/media/'),
		'https://cdn.test/media/thumbnails/cover.webm?v=new%26version'
	);
});

test('media forwarding preserves ranges, conditional requests, HEAD, cookies, and quarantine revalidation', async () => {
	let quarantined = false;
	await withBackend(
		(request, response) => {
			assert.equal(request.url, '/api/media/thumbnails/example.webm?v=123');
			// Node's fetch appends identity for ranges even when it was supplied.
			assert.deepEqual(new Set(request.headers['accept-encoding']?.split(/,\s*/)), new Set(['identity']));
			response.setHeader('cache-control', 'public, no-cache, must-revalidate');
			response.setHeader('content-security-policy', 'sandbox');
			response.setHeader('set-cookie', ['files.session_token=rotated; Path=/; HttpOnly', 'other=kept; Path=/']);
			if (quarantined) {
				response.writeHead(404);
				response.end();
			} else if (request.headers['if-none-match'] === '"fixture"') {
				response.writeHead(304);
				response.end();
			} else {
				response.writeHead(request.headers.range ? 206 : 200, {
					'content-type': 'video/webm',
					'accept-ranges': 'bytes',
					'content-range': 'bytes 0-3/100',
					'content-length': '4',
					etag: '"fixture"'
				});
				response.end('WEBM');
			}
		},
		async () => {
			const thumbnail = new URL(
				thumbnailURL({ identifier: 'example', thumbnailVersion: '123' }, 'webm', 'https://website.test')
			);
			const url = thumbnail.href;
			const target = `${publicMediaTarget(thumbnail.pathname)}${thumbnail.search}`;
			const ranged = await proxyBackend(new Request(url, { headers: { range: 'bytes=0-3' } }), target);
			assert.equal(ranged.status, 206);
			assert.equal(ranged.headers.get('content-range'), 'bytes 0-3/100');
			assert.equal(ranged.headers.get('content-length'), '4');
			assert.equal(ranged.headers.get('cache-control'), 'public, no-cache, must-revalidate, no-transform');
			assert.equal(ranged.headers.get('content-security-policy'), 'sandbox');
			assert.equal(ranged.headers.getSetCookie().length, 2);
			assert.equal(await ranged.text(), 'WEBM');
			const head = await proxyBackend(new Request(url, { method: 'HEAD' }), target);
			assert.equal(head.status, 200);
			assert.equal(head.headers.get('content-length'), '4');
			assert.equal(await head.text(), '');
			const cachedRequest = () => new Request(url, { headers: { 'if-none-match': '"fixture"' } });
			assert.equal((await proxyBackend(cachedRequest(), target)).status, 304);
			quarantined = true;
			const blocked = await proxyBackend(cachedRequest(), target);
			assert.equal(blocked.status, 404);
			assert.equal(blocked.headers.get('cache-control'), 'public, no-cache, must-revalidate, no-transform');
			await blocked.body?.cancel();
			quarantined = false;
			const restored = await proxyBackend(new Request(url), target);
			assert.equal(await restored.text(), 'WEBM');
		}
	);
});

test('streamed uploads retain chunk headers and trusted attribution, and redirects stay manual', async () => {
	await withBackend(
		async (request, response) => {
			assert.equal(request.url, '/api/v1/upload?chunk=1');
			assert.equal(request.method, 'POST');
			assert.equal(request.headers['x-forwarded-for'], '198.51.100.2');
			assert.equal(request.headers['x-real-ip'], undefined);
			assert.equal(request.headers.origin, undefined);
			assert.equal(request.headers.cookie, 'files.session_token=fixture');
			assert.equal(request.headers['chibi-folder-uuid'], 'folder-fixture');
			assert.equal(request.headers['x-api-key'], 'fixture-key');
			let body = '';
			for await (const chunk of request) body += chunk.toString();
			assert.equal(body, 'firstsecond');
			response.writeHead(307, { location: '/another-path' });
			response.end();
		},
		async () => {
			const request = new Request('https://website.test/api/v1/upload?chunk=1', {
				method: 'POST',
				headers: {
					'X-Forwarded-For': 'spoofed',
					'X-Real-IP': 'spoofed',
					Origin: 'https://website.test',
					Cookie: 'files.session_token=fixture',
					'Chibi-Folder-Uuid': 'folder-fixture',
					'X-API-Key': 'fixture-key'
				},
				body: new ReadableStream({
					start(controller) {
						controller.enqueue(new TextEncoder().encode('first'));
						controller.enqueue(new TextEncoder().encode('second'));
						controller.close();
					}
				}),
				duplex: 'half'
			} as RequestInit);
			Object.defineProperty(request, 'ip', { value: '198.51.100.2' });
			await withServerRequestContext(request, async () => {
				const response = await proxyBackend(request);
				assert.equal(response.status, 307);
				assert.equal(response.headers.get('location'), '/another-path');
				await response.body?.cancel();
			});
		}
	);
});

test('SSE delivers its first event while upstream stays open and other requests still complete', async () => {
	await withBackend(
		(request, response) => {
			if (request.url === '/api/v1/sse') {
				response.writeHead(200, { 'content-type': 'text/event-stream' });
				response.write('data: first\n\n');
			} else response.end('ordinary request');
		},
		async () => {
			const controller = new AbortController();
			try {
				const response = await proxyBackend(
					new Request('https://website.test/api/v1/sse', { signal: controller.signal })
				);
				const reader = response.body?.getReader();
				assert.ok(reader);
				const first = await reader.read();
				assert.match(new TextDecoder().decode(first.value), /data: first/);
				const ordinary = await proxyBackend(
					new Request('https://website.test/api/health', { signal: AbortSignal.timeout(2000) })
				);
				assert.equal(await ordinary.text(), 'ordinary request');
				await reader.cancel();
			} finally {
				controller.abort();
			}
		}
	);
});

test('foreign-origin API-key multipart uploads stream 15 MiB without forwarding session cookies', async () => {
	const origin = 'https://danbooru.donmai.us';
	const size = 15 * 1024 * 1024;
	await withBackend(
		async (request, response) => {
			assert.equal(request.headers.origin, origin);
			assert.equal(request.headers.cookie, undefined);
			assert.equal(request.headers['x-api-key'], 'fixture-key');
			let bytes = 0;
			for await (const chunk of request) bytes += chunk.length;
			assert.ok(bytes > size && bytes < size + 1024);
			response.writeHead(201, { 'access-control-allow-origin': '*' });
			response.end('uploaded');
		},
		async () => {
			const body = new FormData();
			body.append('source', `${origin}/posts/5730626`);
			body.append('file', new Blob([new Uint8Array(size)]), 'fixture.jpg');
			const request = new Request('https://website.test/api/v1/upload', {
				method: 'POST',
				headers: { Origin: origin, 'X-API-Key': 'fixture-key', Cookie: 'files.session_token=admin' },
				body,
				signal: AbortSignal.timeout(5000)
			});
			const headers = apiProxyHeaders(request);
			assert.ok(headers instanceof Headers);
			await withServerRequestContext(request, async () => {
				recordSessionCookie('files.session_token', 'rotated-admin');
				const response = await proxyBackend(request, undefined, { headers });
				assert.equal(response.status, 201);
				assert.equal(response.headers.get('access-control-allow-origin'), '*');
				assert.equal(await response.text(), 'uploaded');
			});
		}
	);
});
