import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import type { paths } from '@/utils/openapiSchema';
import createClient from 'openapi-fetch';
import { chunkRanges, isRetryableUploadError, sendMultipart, transferGuestUpload, transferUpload } from './upload';

describe('upload chunk boundaries', () => {
	test('covers a final partial chunk without gaps or overlap', () => {
		assert.deepEqual(chunkRanges(10, 4), [
			{ start: 0, end: 4 },
			{ start: 4, end: 8 },
			{ start: 8, end: 10 }
		]);
		assert.deepEqual(chunkRanges(8, 4), [
			{ start: 0, end: 4 },
			{ start: 4, end: 8 }
		]);
	});
	test('supports files larger than 4 GiB without bitwise truncation', () => {
		assert.deepEqual(chunkRanges(2 ** 32 + 7, 2 ** 31).at(-1), { start: 2 ** 32, end: 2 ** 32 + 7 });
	});
	test('covers an empty file and rejects invalid chunk sizes', () => {
		assert.deepEqual(chunkRanges(0, 4), [{ start: 0, end: 0 }]);
		for (const size of [0, -1, 1.5, Number.NaN])
			assert.throws(() => chunkRanges(10, size), /Invalid upload chunk size/);
	});
});

class FakeXHR {
	static instances: FakeXHR[] = [];
	static status = 201;
	static response = '';
	static pending = false;
	status = FakeXHR.status;
	responseText = FakeXHR.response;
	withCredentials = false;
	timeout = 0;
	headers: Record<string, string> = {};
	body?: FormData;
	url = '';
	method = '';
	abortCount = 0;
	upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
	onload?: () => void;
	onerror?: () => void;
	ontimeout?: () => void;
	onabort?: () => void;
	constructor() {
		FakeXHR.instances.push(this);
	}
	open(method: string, url: string) {
		this.method = method;
		this.url = url;
	}
	setRequestHeader(key: string, value: string) {
		this.headers[key] = value;
	}
	send(body: FormData) {
		this.body = body;
		if (!FakeXHR.pending)
			queueMicrotask(() => {
				this.upload.onprogress?.({ lengthComputable: true, loaded: 4, total: 8 });
				this.onload?.();
			});
	}
	abort() {
		this.abortCount++;
		this.onabort?.();
	}
}
const original = Object.getOwnPropertyDescriptor(globalThis, 'XMLHttpRequest');
beforeEach(() => {
	FakeXHR.instances = [];
	FakeXHR.status = 201;
	FakeXHR.response = '';
	FakeXHR.pending = false;
	Object.defineProperty(globalThis, 'XMLHttpRequest', { configurable: true, writable: true, value: FakeXHR });
});
afterEach(() => {
	if (original) Object.defineProperty(globalThis, 'XMLHttpRequest', original);
	else Reflect.deleteProperty(globalThis, 'XMLHttpRequest');
});
function request(signal: AbortSignal, onProgress = (_loaded: number, _total: number) => {}) {
	const body = new FormData();
	body.append('file', new Blob(['test']), 'test.txt');
	return sendMultipart({
		url: '/api/v1/upload',
		method: 'POST',
		signal,
		body,
		headers: { 'chibi-folder-uuid': 'folder' },
		onProgress
	});
}
test('multipart preserves destination/auth, reports progress, and detaches abort listener after success', async () => {
	const controller = new AbortController();
	const progress: number[] = [];
	await request(controller.signal, (loaded, total) => progress.push(loaded / total));
	const xhr = FakeXHR.instances[0];
	assert.equal(xhr.withCredentials, true);
	assert.deepEqual(xhr.headers, { 'chibi-folder-uuid': 'folder' });
	assert.ok(xhr.body?.get('file') instanceof Blob);
	assert.deepEqual(progress, [0.5]);
	controller.abort();
	assert.equal(xhr.abortCount, 0);
});
test('backend rejection preserves its error message', async () => {
	FakeXHR.status = 413;
	FakeXHR.response = JSON.stringify({ message: 'Quota exceeded' });
	await assert.rejects(request(new AbortController().signal), /Quota exceeded/);
});
test('a proxy HTML error does not mask the HTTP failure', async () => {
	FakeXHR.status = 502;
	FakeXHR.response = '<html>Bad gateway</html>';
	await assert.rejects(request(new AbortController().signal), /Upload failed \(502\)/);
});
test('pause aborts an in-flight request and pre-aborted requests send nothing', async () => {
	FakeXHR.pending = true;
	const controller = new AbortController();
	const pending = request(controller.signal);
	controller.abort();
	await assert.rejects(pending, { name: 'AbortError' });
	assert.equal(FakeXHR.instances[0].abortCount, 1);
	await assert.rejects(request(controller.signal), { name: 'AbortError' });
	assert.equal(FakeXHR.instances.length, 1);
});

test('empty files use the direct multipart fallback because sessions require positive size', async () => {
	await transferUpload({
		files: [new File([], 'empty.txt')],
		destination: { tagUuid: 'tag' },
		chunkSize: 5,
		signal: new AbortController().signal,
		onSession: () => assert.fail('Empty files must not create a session'),
		onProgress: () => {},
		onAssembling: () => assert.fail('Empty files must not poll assembly')
	});
	const xhr = FakeXHR.instances[0];
	assert.equal(xhr.url, '/api/v1/upload');
	assert.deepEqual(xhr.headers, { 'chibi-tag-uuid': 'tag' });
	assert.equal((xhr.body?.get('file') as Blob).size, 0);
});

test('guest transfers use multipart, keep anonymous ownership, and return the public filename', async () => {
	FakeXHR.response = JSON.stringify({ uuid: 'guest-file', filename: 'stored.txt' });
	const progress: number[] = [];
	const result = await transferGuestUpload({
		files: [new File(['file data'], 'guest.txt')],
		destination: {},
		chunkSize: 4,
		onSession: () => assert.fail('Small guest uploads use multipart'),
		onAssembling: () => assert.fail('Small guest uploads do not need assembly'),
		signal: new AbortController().signal,
		onProgress: update => progress.push(update.transferredPercent)
	});
	const xhr = FakeXHR.instances[0];
	assert.equal(xhr.url, '/api/v1/upload');
	assert.equal(xhr.headers['x-files-user'], 'anonymous');
	assert.deepEqual(progress, [50]);
	assert.deepEqual(result, { fileUuid: 'guest-file', storedFilename: 'stored.txt' });
});

test('an upload toggle change gives guests an actionable error on the homepage', async () => {
	FakeXHR.status = 401;
	await assert.rejects(
		transferGuestUpload({
			files: [new File(['file data'], 'guest.txt')],
			destination: {},
			chunkSize: 4,
			onSession: () => assert.fail('Small guest uploads use multipart'),
			onAssembling: () => assert.fail('Small guest uploads do not need assembly'),
			signal: new AbortController().signal,
			onProgress: () => {}
		}),
		/Guest uploads are unavailable. Sign in to upload./
	);
});

test('large guest uploads use a token for chunks and return the completed file link', async () => {
	FakeXHR.status = 204;
	const token = 'a'.repeat(64);
	const chunkSize = 8 * 1024 * 1024;
	const chunk = new Blob([new Uint8Array(chunkSize)]);
	const file = new File(
		Array.from({ length: 12 }, () => chunk),
		'large.txt'
	);
	const requests: string[] = [];
	const descriptor = { sessionUuid: 'guest-session', totalChunks: 12, expiresAt: '2099-01-01T00:00:00Z' };
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			requests.push(request.method);
			assert.equal(request.headers.get('x-files-user'), 'anonymous');
			if (request.method === 'POST') {
				assert.equal(request.headers.get('x-upload-session-token'), null);
				assert.deepEqual(await request.json(), { filename: file.name, totalSize: file.size, chunkSize });
				return Response.json({ ...descriptor, sessionToken: token }, { status: 201 });
			}
			assert.equal(request.headers.get('x-upload-session-token'), token);
			return Response.json({
				...descriptor,
				status: 'completed',
				receivedChunks: [],
				result: { uuid: 'guest-file', identifier: 'stored', filename: 'stored.txt' }
			});
		}
	});
	const result = await transferGuestUpload({
		files: [file],
		destination: {},
		chunkSize,
		client,
		signal: new AbortController().signal,
		onSession: session => assert.deepEqual(session, { ...descriptor, sessionToken: token }),
		onProgress: () => {},
		onAssembling: () => {}
	});
	assert.deepEqual(requests, ['POST', 'GET']);
	assert.equal(FakeXHR.instances.length, 12);
	for (const [index, xhr] of FakeXHR.instances.entries()) {
		assert.equal(xhr.url, `/api/v1/upload-sessions/guest-session/chunks/${index}`);
		assert.equal(xhr.headers['x-upload-session-token'], token);
		assert.equal(xhr.headers['x-files-user'], 'anonymous');
	}
	assert.deepEqual(result, { fileUuid: 'guest-file', storedFilename: 'stored.txt' });
});

test('guest S3 uploads authenticate to Chibisafe and send no session headers to the bucket', async () => {
	FakeXHR.status = 200;
	const token = 'a'.repeat(64);
	const descriptor = {
		sessionUuid: 'guest-session',
		totalChunks: 1,
		expiresAt: '2099-01-01T00:00:00Z',
		transport: 's3'
	};
	const signedUrl = 'https://bucket.test/upload?signature=test';
	const calls: string[] = [];
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: request => {
			const path = new URL(request.url).pathname;
			calls.push(path);
			assert.equal(request.headers.get('x-files-user'), 'anonymous');
			assert.equal(
				request.headers.get('x-upload-session-token'),
				path === '/api/v1/upload-sessions' ? null : token
			);
			if (path === '/api/v1/upload-sessions')
				return Promise.resolve(Response.json({ ...descriptor, sessionToken: token }, { status: 201 }));
			if (path.endsWith('/parts/0')) return Promise.resolve(Response.json({ url: signedUrl }));
			if (path.endsWith('/complete')) return Promise.resolve(new Response(null, { status: 204 }));
			return Promise.resolve(
				Response.json({
					...descriptor,
					status: 'completed',
					receivedChunks: [],
					result: { uuid: 'guest-file', identifier: 'stored', filename: 'stored.txt' }
				})
			);
		}
	});

	const result = await transferUpload({
		files: [new File(['test'], 'guest.txt')],
		destination: {},
		chunkSize: 4,
		guest: true,
		client,
		signal: new AbortController().signal,
		onSession: () => {},
		onProgress: () => {},
		onAssembling: () => {}
	});

	assert.deepEqual(calls, [
		'/api/v1/upload-sessions',
		'/api/v1/upload-sessions/guest-session/parts/0',
		'/api/v1/upload-sessions/guest-session/complete',
		'/api/v1/upload-sessions/guest-session'
	]);
	assert.equal(FakeXHR.instances.length, 1);
	const [xhr] = FakeXHR.instances;
	assert.equal(xhr.method, 'PUT');
	assert.equal(xhr.url, signedUrl);
	assert.equal(xhr.withCredentials, false);
	assert.deepEqual(xhr.headers, {});
	assert.deepEqual(result, { fileUuid: 'guest-file', storedFilename: 'stored.txt' });
});

test('session resume skips received chunks and sends only the missing byte range', async () => {
	FakeXHR.status = 204;
	let reads = 0;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			assert.equal(request.method, 'GET');
			reads++;
			return Response.json({
				sessionUuid: 'saved',
				totalChunks: 2,
				receivedChunks: reads === 1 ? [0] : [0, 1],
				status: reads === 1 ? 'pending' : 'completed',
				expiresAt: '2099-01-01T00:00:00Z'
			});
		}
	});
	await transferUpload({
		files: [new File(['abcdefgh'], 'file.txt')],
		destination: {},
		chunkSize: 4,
		sessionUuid: 'saved',
		client,
		signal: new AbortController().signal,
		onSession: session => assert.equal(session.sessionUuid, 'saved'),
		onProgress: () => {},
		onAssembling: () => {}
	});
	assert.equal(FakeXHR.instances.length, 1);
	assert.equal(FakeXHR.instances[0].url, '/api/v1/upload-sessions/saved/chunks/1');
	const blob = FakeXHR.instances[0].body?.get('file');
	assert.ok(blob instanceof Blob);
	assert.equal(await blob.text(), 'efgh');
});

test('lost final-chunk response reconciles completed server state instead of reporting failure', async () => {
	let reads = 0;
	FakeXHR.status = 503;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () =>
			Response.json({
				sessionUuid: 'saved',
				totalChunks: 1,
				receivedChunks: ++reads === 1 ? [] : [0],
				status: reads === 1 ? 'pending' : 'completed',
				expiresAt: '2099-01-01T00:00:00Z'
			})
	});
	await transferUpload({
		files: [new File(['data'], 'file.txt')],
		destination: {},
		chunkSize: 4,
		sessionUuid: 'saved',
		client,
		signal: new AbortController().signal,
		onSession: () => {},
		onProgress: () => {},
		onAssembling: () => {}
	});
	assert.equal(reads, 2);
	assert.equal(FakeXHR.instances.length, 1);
});

test('chunk transport rejects unexpected 2xx while direct uploads still accept 201', async () => {
	const body = new FormData();
	body.append('file', new Blob(['x']), 'x');
	await assert.rejects(
		sendMultipart({
			url: '/chunks/0',
			method: 'PUT',
			body,
			signal: new AbortController().signal,
			expectedStatus: 204,
			onProgress: () => {}
		}),
		/Upload failed \(201\)/
	);
	await request(new AbortController().signal);
});

test('session descriptor is saved and progress waits for chunk acknowledgement', async () => {
	FakeXHR.pending = true;
	FakeXHR.status = 204;
	const progress: number[] = [];
	const descriptor = { sessionUuid: 'new', totalChunks: 1, expiresAt: '2099-01-01' };
	let created = false;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			if (request.method === 'POST') {
				created = true;
				assert.deepEqual(await request.json(), {
					filename: 'x',
					totalSize: 4,
					chunkSize: 4,
					tagUuid: 'tag'
				});
				return Response.json(descriptor);
			}
			return Response.json({ ...descriptor, receivedChunks: [0], status: 'completed' });
		}
	});
	const pending = transferUpload({
		files: [new File(['data'], 'x')],
		destination: { tagUuid: 'tag' },
		chunkSize: 4,
		signal: new AbortController().signal,
		client,
		onSession: session => assert.deepEqual(session, descriptor),
		onProgress: state => progress.push(state.percent),
		onAssembling: () => assert.equal(progress.at(-1), 100)
	});
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(created, true);
	const xhr = FakeXHR.instances[0];
	assert.deepEqual([...xhr.body!.keys()], ['file']);
	assert.deepEqual(xhr.headers, {});
	xhr.upload.onprogress?.({ lengthComputable: true, loaded: 4, total: 4 });
	assert.ok(progress.every(value => value === 0));
	xhr.onload?.();
	await pending;
	assert.equal(progress.at(-1), 100);
});

test('processing status outages remain processing and recover without sending chunks', async () => {
	let reads = 0;
	const states: (string | undefined)[] = [];
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () => {
			reads++;
			if (reads === 2) return Response.json({ message: 'Unavailable' }, { status: 503 });
			return Response.json({
				sessionUuid: 'saved',
				totalChunks: 1,
				receivedChunks: [0],
				status: reads < 4 ? 'assembling' : 'completed',
				expiresAt: '2099-01-01'
			});
		}
	});
	await transferUpload({
		files: [new File(['data'], 'x')],
		destination: {},
		chunkSize: 4,
		sessionUuid: 'saved',
		signal: new AbortController().signal,
		client,
		onSession: () => {},
		onProgress: () => {},
		onAssembling: error => states.push(error)
	});
	assert.equal(reads, 4);
	assert.ok(states.some(error => error?.includes('Checking again')));
	assert.equal(states.at(-1), undefined);
	assert.equal(FakeXHR.instances.length, 0);
});

test('multipart 401 produces a non-retryable session-expired error', async () => {
	FakeXHR.status = 401;
	FakeXHR.response = JSON.stringify({ message: 'Unauthorized' });
	await assert.rejects(request(new AbortController().signal), cause => {
		assert.ok(cause instanceof Error);
		assert.equal(cause.name, 'SessionExpiredError');
		assert.equal(isRetryableUploadError(cause), false);
		return true;
	});
});
