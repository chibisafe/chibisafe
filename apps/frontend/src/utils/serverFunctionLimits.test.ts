import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SERVER_FUNCTION_BODY_LIMIT, limitServerFunctionRequest } from './serverFunctionLimits.server';

test('oversized RPCs are rejected even without Content-Length or with a dishonest size', async () => {
	for (const declared of [undefined, '1', `${SERVER_FUNCTION_BODY_LIMIT + 1}`]) {
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array(SERVER_FUNCTION_BODY_LIMIT + 1));
			},
			cancel() {
				cancelled = true;
			}
		});
		const headers = new Headers();
		if (declared) headers.set('Content-Length', declared);
		const request = new Request('https://frontend.test/_serverFn/fixture', {
			method: 'POST',
			headers,
			body: stream,
			duplex: 'half'
		} as RequestInit);
		const result = await limitServerFunctionRequest(request);
		assert.ok(result instanceof Response);
		assert.equal(result.status, 413);
		assert.equal(cancelled, true);
	}
});

test('ordinary forms survive bounded parsing and uploads keep their separate chunk transport', async () => {
	const form = new FormData();
	form.set('username', 'fixture');
	form.set('password', 'fixture-password');
	const request = new Request('https://frontend.test/_serverFn/fixture', { method: 'POST', body: form });
	const adapter = new Proxy(request, { get: (target, key) => Reflect.get(target, key, target) });
	const result = await limitServerFunctionRequest(adapter);
	assert.ok(result instanceof Request);
	assert.equal((await result.formData()).get('username'), 'fixture');
	const upload = new Request('https://frontend.test/api/v1/upload', {
		method: 'POST',
		body: new Uint8Array(SERVER_FUNCTION_BODY_LIMIT + 1)
	});
	assert.equal(await limitServerFunctionRequest(upload), upload);
	await upload.body?.cancel();
});
