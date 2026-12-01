import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { after, test } from 'node:test';
import { apiFetch } from './apiFetch';

const server = createServer((request, response) => {
	if (request.url === '/headers-only') {
		response.writeHead(200, { 'content-type': 'application/json' });
		response.flushHeaders();
	} else if (request.url === '/ok') {
		response.end('ok');
	}
	// Other paths intentionally never respond.
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
if (!address || typeof address === 'string') throw new Error('Missing test server address');
const base = `http://127.0.0.1:${address.port}`;
after(() => {
	server.closeAllConnections();
	server.close();
});

test('stalled API request times out while independent requests still succeed', async () => {
	const stalled = assert.rejects(apiFetch(new Request(`${base}/stalled`), 100), { name: 'TimeoutError' });
	assert.equal(await (await apiFetch(new Request(`${base}/ok`))).text(), 'ok');
	await stalled;
});
test('deadline covers a stalled JSON body after headers arrive', async () => {
	const response = await apiFetch(new Request(`${base}/headers-only`), 100);
	await assert.rejects(response.json());
});
test('preserves caller cancellation', async () => {
	const controller = new AbortController();
	const result = apiFetch(new Request(`${base}/stalled`, { signal: controller.signal }));
	controller.abort();
	await assert.rejects(result, { name: 'AbortError' });
});

test('only thumbnail regeneration POST requests receive the longer deadline', async t => {
	const timeouts: number[] = [];
	t.mock.method(AbortSignal, 'timeout', (timeoutMs: number) => {
		timeouts.push(timeoutMs);
		return new AbortController().signal;
	});
	t.mock.method(globalThis, 'fetch', async () => new Response('ok'));
	for (const [method, path] of [
		['POST', '/api/v1/files/bulk-regenerate-thumbnails'],
		['POST', '/api/v1/files/file-a/regenerate-thumbnail'],
		['GET', '/api/v1/files/bulk-regenerate-thumbnails'],
		['POST', '/api/v1/files/bulk-delete'],
		['POST', '/api/v1/files/file-a/regenerate-thumbnail/other']
	])
		await apiFetch(new Request(`${base}${path}`, { method }));
	assert.deepEqual(timeouts, [300_000, 300_000, 30_000, 30_000, 30_000]);
});
