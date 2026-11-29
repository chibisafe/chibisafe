import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createSecureServer } from 'node:http2';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Agent, fetch as undiciFetch } from 'undici';

const certificate = fileURLToPath(new URL('./fixtures/http2-test-cert.pem', import.meta.url));

// Trust the test-only localhost certificate in a subprocess. Enable HTTP/2
// explicitly so Node 24 also exercises the shared-dispatcher regression.
async function checkStreamIsolation() {
	const apiAgent = new Agent({ allowH2: true });
	const { eventStreamFetch } = await import('../src/lib/eventStreamFetch.server.ts');
	const server = createSecureServer({
		key: readFileSync(new URL('./fixtures/http2-test-key.pem', import.meta.url)),
		cert: readFileSync(certificate),
		allowHTTP1: true
	});
	const sockets = new Set();
	server.on('connection', socket => {
		sockets.add(socket);
		socket.on('close', () => sockets.delete(socket));
	});
	let streamResponse;
	let resolveOpened;
	const opened = new Promise(resolve => {
		resolveOpened = resolve;
	});
	server.on('request', (request, response) => {
		if (request.url === '/sse') {
			streamResponse = response;
			resolveOpened(request.httpVersionMajor);
		} else {
			response.writeHead(200, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ method: request.method, version: request.httpVersionMajor }));
		}
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const base = `https://localhost:${server.address().port}`;
	const controller = new AbortController();
	const pending = eventStreamFetch(new Request(`${base}/sse`, { signal: controller.signal }));
	try {
		assert.equal(await opened, 1, 'SSE must use its own HTTP/1.1 transport');
		async function checkOrdinaryRequests() {
			for (const method of ['POST', 'GET']) {
				const response = await undiciFetch(`${base}/api`, {
					method,
					dispatcher: apiAgent,
					signal: AbortSignal.timeout(2000)
				});
				assert.equal(response.status, 200);
				assert.deepEqual(await response.json(), { method, version: 2 });
			}
		}
		// Neither a stream waiting for its first heartbeat nor an open response body
		// may queue folder creation/account requests behind it.
		await checkOrdinaryRequests();
		streamResponse.writeHead(200, { 'content-type': 'text/event-stream' });
		streamResponse.write(': heartbeat\n\n');
		const stream = await pending;
		assert.equal(stream.status, 200);
		await checkOrdinaryRequests();
		await stream.body.cancel();
	} finally {
		controller.abort();
		await pending.catch(() => {});
		for (const socket of sockets) socket.destroy();
		await new Promise(resolve => server.close(resolve));
		await apiAgent.close();
	}
}

if (process.env.CHIBISAFE_SSE_TEST_CHILD === '1') {
	await checkStreamIsolation();
} else {
	test('SSE does not block HTTP/2 API calls before headers or while streaming', async () => {
		await promisify(execFile)(process.execPath, ['--import=tsx', fileURLToPath(import.meta.url)], {
			env: { ...process.env, NODE_EXTRA_CA_CERTS: certificate, CHIBISAFE_SSE_TEST_CHILD: '1' },
			timeout: 10000
		});
	});
}
