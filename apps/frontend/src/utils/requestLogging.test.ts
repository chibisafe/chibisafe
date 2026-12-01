import assert from 'node:assert/strict';
import { test } from 'node:test';
import { logServerRequest, requestLogTarget, requestLogUrl } from './requestLogging.server';

test('logs request method, URL, status and body completion with linked backend IDs', async () => {
	const lines: string[] = [];
	const original = console.info;
	console.info = line => lines.push(String(line));
	try {
		const response = await logServerRequest('request', new Request('http://localhost/folders'), () =>
			logServerRequest(
				'backend',
				new Request('https://backend.test/api/v1/folders', { method: 'POST' }),
				async () => new Response('created', { status: 201 })
			)
		);
		assert.equal(await response.text(), 'created');
		assert.ok(lines.some(line => line.includes('POST https://backend.test/api/v1/folders 201 HEADERS')));
		assert.ok(lines.some(line => line.includes('POST https://backend.test/api/v1/folders 201 END')));
		const incoming = lines[0].match(/\[http:request\] (\S+)/)?.[1];
		assert.ok(incoming);
		assert.ok(lines.some(line => line.includes(`parent=${incoming}`)));
		assert.ok(lines.every(line => /\d+ms$/.test(line)));
	} finally {
		console.info = original;
	}
});

test('logs timeout without inventing an HTTP response code', async () => {
	const lines: string[] = [];
	const original = console.info;
	console.info = line => lines.push(String(line));
	try {
		await assert.rejects(
			logServerRequest('backend', new Request('https://backend.test/stalled'), async () => {
				throw new DOMException('Timeout', 'TimeoutError');
			}),
			{ name: 'TimeoutError' }
		);
		assert.ok(lines.some(line => line.includes('NO_RESPONSE TimeoutError')));
	} finally {
		console.info = original;
	}
});

test('logs body failures after headers and propagates cancellation without buffering streams', async () => {
	const lines: string[] = [];
	const original = console.info;
	console.info = line => lines.push(String(line));
	try {
		let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
		const response = await logServerRequest(
			'proxy',
			new Request('https://backend.test/sse'),
			async () =>
				new Response(
					new ReadableStream<Uint8Array>({
						start(value) {
							controller = value;
						}
					})
				)
		);
		assert.ok(lines.some(line => line.includes('200 HEADERS')));
		assert.ok(!lines.some(line => line.includes('200 END')));
		controller?.error(new DOMException('Aborted', 'AbortError'));
		await assert.rejects(response.text(), { name: 'AbortError' });
		assert.ok(lines.some(line => line.includes('200 AbortError')));
		let cancelled = false;
		const stream = await logServerRequest(
			'proxy',
			new Request('https://backend.test/sse'),
			async () =>
				new Response(
					new ReadableStream({
						cancel() {
							cancelled = true;
						}
					})
				)
		);
		await stream.body?.cancel();
		assert.equal(cancelled, true);
		assert.ok(lines.some(line => line.includes('200 CANCELLED')));
	} finally {
		console.info = original;
	}
});

test('redacts URL credentials and secret query parameters, retaining useful request queries', () => {
	const result = requestLogUrl('https://user:password@backend.test/files?limit=50&token=secret&apiKey=secret');
	assert.ok(!result.includes('user'));
	assert.ok(!result.includes('password'));
	assert.ok(!result.includes('secret'));
	assert.equal(new URL(result).searchParams.get('limit'), '50');
	assert.equal(new URL(result).searchParams.get('token'), null);
	assert.ok(!requestLogUrl('https://frontend.test/a/public').includes('public'));
});

test('invite, share and nested redirect capabilities never reach lifecycle logs', async () => {
	const secret = 'private-capability';
	const paths = [
		`/auth/register?invite=${secret}&limit=25`,
		`/a/${secret}?sort=new`,
		`/share/${secret}?sort=new`,
		`/og/share/${secret}.png`,
		`/api/media/${secret}.jpg`,
		`/thumbnails/${secret}.webp`,
		`/unknown/${secret}?custom=${secret}`,
		`/%73hare/${secret}`,
		`/api/v1/folders/public/${secret}/files?limit=25`,
		`/api/v1/folders/public/${secret}/zip`,
		`/auth/login?redirect_url=${encodeURIComponent(`/share/${secret}`)}`
	];
	const lines: string[] = [];
	const original = console.info;
	console.info = line => lines.push(String(line));
	try {
		for (const path of paths) {
			const response = await logServerRequest(
				'request',
				new Request(`https://frontend.test${path}`),
				() => new Response('ok')
			);
			await response.text();
		}
		assert.equal(lines.length, paths.length * 3);
		assert.ok(lines.every(line => !line.includes(secret)));
		assert.ok(lines.some(line => line.includes('limit=25')));
		assert.ok(lines.every(line => !line.includes('sort=')));
	} finally {
		console.info = original;
	}
});

test('server functions log readable exports without encoded query payloads', async () => {
	const id = Buffer.from(
		JSON.stringify({
			file: '/src/lib/session.functions.ts?tss-serverfn-split',
			export: 'hasSession_createServerFn_handler'
		})
	).toString('base64url');
	assert.equal(
		await requestLogTarget(`http://localhost/_serverFn/${id}?payload=private`),
		'serverFn:hasSession (src/lib/session.functions.ts)'
	);
	assert.equal(await requestLogTarget('http://localhost/_serverFn/opaque?token=private'), 'serverFn:unknown');
	const malicious = Buffer.from(JSON.stringify({ file: '/src/a.ts', export: 'name\nforged-log' })).toString(
		'base64url'
	);
	assert.equal(await requestLogTarget(`http://localhost/_serverFn/${malicious}`), 'serverFn:unknown');
});

test('dynamic route server functions decode dollar filenames and omit RPC arguments', async () => {
	const id =
		'eyJmaWxlIjoiL3NyYy9yb3V0ZXMvX2RlZmF1bHQuX2Rhc2hib2FyZC5mb2xkZXJzLiR1dWlkLnRzeD90c3Mtc2VydmVyZm4tc3BsaXQiLCJleHBvcnQiOiJmZXRjaEZvbGRlcnNQYWdlX2NyZWF0ZVNlcnZlckZuX2hhbmRsZXIifQ';
	assert.equal(
		await requestLogTarget(`http://localhost/_serverFn/${id}?payload=private`),
		'serverFn:fetchFoldersPage (src/routes/_default._dashboard.folders.$uuid.tsx)'
	);
	assert.equal(
		await requestLogTarget(`http://localhost/_serverFn/${id}/extra?payload=private`),
		'serverFn:fetchFoldersPage (src/routes/_default._dashboard.folders.$uuid.tsx)'
	);
	assert.equal(
		await requestLogTarget('http://localhost/_serverFn/opaque?payload=private&token=secret'),
		'serverFn:unknown'
	);
});

test('production server function names appear in every lifecycle log and preserve linked backend IDs', async () => {
	const id = 'b8e06a4e4d14d0662cd0b208fde1dd7a4aae1abc562f7a2e06c5bf357adff3c1';
	const lines: string[] = [];
	const original = console.info;
	console.info = line => lines.push(String(line));
	try {
		const response = await logServerRequest(
			'request',
			new Request(`http://chibisafe.moe/_serverFn/${id}?payload=private&token=secret`, { method: 'POST' }),
			() =>
				logServerRequest(
					'backend',
					new Request('https://backend.test/api/v1/folders'),
					() => new Response('created')
				),
			async functionId => {
				assert.equal(functionId, id);
				return { name: 'mutateLibrary', filename: 'src/actions/library.ts' };
			}
		);
		assert.equal(await response.text(), 'created');
		const incoming = lines.filter(line => line.includes('[http:request]'));
		assert.equal(incoming.length, 3);
		assert.ok(incoming.every(line => line.includes('POST serverFn:mutateLibrary (src/actions/library.ts)')));
		assert.match(incoming[0], /START \d+ms$/);
		assert.match(incoming[1], /200 HEADERS \d+ms$/);
		assert.match(incoming[2], /200 END \d+ms$/);
		assert.ok(lines.every(line => !/_serverFn|private|secret/.test(line)));
		const requestId = incoming[0].match(/\[http:request\] (\S+)/)?.[1];
		assert.ok(requestId);
		assert.ok(lines.some(line => line.includes('[http:backend]') && line.includes(`parent=${requestId}`)));
	} finally {
		console.info = original;
	}
});

test('unresolvable server functions omit raw routes and RPC arguments without preventing the response', async () => {
	const lines: string[] = [];
	const original = console.info;
	console.info = line => lines.push(String(line));
	try {
		const response = await logServerRequest(
			'request',
			new Request('http://localhost/_serverFn/missing?payload=private&token=secret'),
			() => new Response(null, { status: 404 }),
			async () => {
				throw new Error('Server function not found');
			}
		);
		assert.equal(response.status, 404);
		assert.equal(lines.length, 3);
		assert.ok(lines.every(line => line.includes('GET serverFn:unknown')));
		assert.ok(lines.every(line => !/_serverFn|private|secret/.test(line)));
	} finally {
		console.info = original;
	}
});

test('malformed server function IDs and invalid metadata never fall back to raw routes', async () => {
	for (const path of [
		'/_serverFn',
		'/_serverFn/',
		'/_serverFn/%',
		'/_serverFn/unknown/extra',
		`/_serverFn/${'a'.repeat(4097)}`
	])
		assert.equal(await requestLogTarget(`http://localhost${path}?payload=private`), 'serverFn:unknown');
	for (const metadata of [
		undefined,
		{ name: 'name\nforged-log', filename: 'src/actions/library.ts' },
		{ name: 'mutateLibrary', filename: 'src/actions/library.ts\nforged-log' }
	])
		assert.equal(
			await requestLogTarget('http://localhost/_serverFn/opaque', async () => metadata),
			'serverFn:unknown'
		);
	assert.equal(
		await requestLogTarget('https://backend.test/files?limit=50&token=secret'),
		requestLogUrl('https://backend.test/files?limit=50&token=secret')
	);
});
