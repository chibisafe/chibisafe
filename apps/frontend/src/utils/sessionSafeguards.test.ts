import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicAPIClient } from '@/lib/openAPIClient';
import type { UploadTask } from '@/store/uploads';
import { isRedirect } from '@tanstack/react-router';
import createClient from 'openapi-fetch';
import { error as actionError } from './actions';
import type { paths } from './openapiSchema';
import { loadProtected, sessionResult } from './protectedLoader';
import { createSessionExpiry } from './sessionExpiry';
import { createSessionProbe } from './sessionProbe';
import { SessionExpiredError, sessionMiddleware } from './sessionQueries';
import { createUploadQueue } from './uploadQueue';
import { restoreUploads, serializeUploads } from './uploadRecovery';

test('protected loader 401 survives serialization and redirects to the requested route', async () => {
	for (const path of [
		'/folders/one?tags=two',
		'/tags/one',
		'/admin/users?user=one',
		'/admin/bans/one',
		'/admin/quarantine'
	]) {
		const client = createClient<paths>({
			baseUrl: 'https://fixture.test',
			fetch: async () => Response.json({ message: 'Unauthorized' }, { status: 401 })
		});
		client.use(sessionMiddleware(() => {}));
		const result = await sessionResult(() => client.GET('/api/v1/users/me'));
		const serialized: typeof result = JSON.parse(JSON.stringify(result));
		await assert.rejects(loadProtected(Promise.resolve(serialized), path), cause => {
			assert.ok(isRedirect(cause));
			assert.equal(new URL(cause.options.href!, 'https://fixture.test').searchParams.get('redirect_url'), path);
			return true;
		});
	}
});

test('protected loader success and non-authentication failures preserve their meaning', async () => {
	assert.deepEqual(
		await loadProtected(
			sessionResult(async () => ({ count: 0 })),
			'/folders'
		),
		{ count: 0 }
	);
	for (const message of ['Forbidden', 'Offline', 'Backend unavailable']) {
		await assert.rejects(
			loadProtected(
				sessionResult(async () => {
					throw new Error(message);
				}),
				'/folders'
			),
			{ message }
		);
	}
});

test('form results preserve a serializable auth status without misclassifying validation errors', () => {
	const expired = JSON.parse(JSON.stringify(actionError(new SessionExpiredError())));
	assert.equal(expired.status, 401);
	assert.equal(expired.ok, false);
	assert.equal(actionError('Forbidden').status, undefined);
	assert.equal(actionError({ name: 'Required' }).status, undefined);
});

test('session redirect runs recovery first, redirects once and preserves return queries', () => {
	const calls: string[] = [];
	const expiry = createSessionExpiry(() => ({
		pathname: '/folders/one',
		search: '?tags=two',
		replace: href => {
			calls.push(String(href));
		}
	}));
	const unsubscribe = expiry.beforeRedirect(() => {
		calls.push('removed');
	});
	unsubscribe();
	expiry.beforeRedirect(() => {
		calls.push('checkpoint');
	});
	expiry.beforeRedirect(() => {
		calls.push('close-stream');
	});
	expiry.expire();
	expiry.expire();
	assert.deepEqual(calls, ['checkpoint', 'close-stream', '/auth/login?redirect_url=%2Ffolders%2Fone%3Ftags%3Dtwo']);
	const login = createSessionExpiry(() => ({
		pathname: '/auth/login',
		search: '',
		replace: () => assert.fail('login loop')
	}));
	login.expire();
});

test('SSE probes deduplicate concurrent errors, throttle retries and only expire a confirmed session', async () => {
	let clock = 0;
	let checks = 0;
	let redirects = 0;
	let resolve: (valid: boolean) => void = () => {};
	const probe = createSessionProbe(
		() => {
			checks++;
			return new Promise<boolean>(done => {
				resolve = done;
			});
		},
		() => {
			redirects++;
		},
		() => clock
	);
	const pending = probe.check();
	await probe.check();
	assert.equal(checks, 1);
	resolve(true);
	await pending;
	await probe.check();
	assert.equal(checks, 1);
	clock = 5000;
	const expired = probe.check();
	resolve(false);
	await expired;
	assert.equal(redirects, 1);
	clock = 10000;
	const stopped = probe.check();
	probe.stop();
	resolve(false);
	await stopped;
	assert.equal(redirects, 1);
	const offline = createSessionProbe(
		async () => {
			throw new TypeError('Offline');
		},
		() => assert.fail('network failure is not expiry')
	);
	await offline.check();
});

test('public API 401 remains a page error rather than a session-expired exception', async () => {
	const result = await publicAPIClient.GET('/api/v1/folders/public/{shareIdentifier}', {
		params: { path: { shareIdentifier: 'expired' } },
		baseUrl: 'https://fixture.test',
		fetch: async () => Response.json({ message: 'Link unavailable' }, { status: 401 })
	});
	assert.equal(result.response.status, 401);
	assert.equal(result.error?.message, 'Link unavailable');
});

test('expiry stops active uploads and checkpoints their session before navigation, without replay', async () => {
	let tasks: UploadTask[] = [];
	let checkpoint = '';
	let attempts = 0;
	let aborted = false;
	const queue = createUploadQueue({
		get: () => tasks,
		set: value => {
			tasks = value;
		},
		persist: () => {
			checkpoint = serializeUploads(tasks);
		},
		refresh: () => {},
		transfer: async ({ signal, onSession }) => {
			attempts++;
			onSession?.({ sessionUuid: 'saved-session', totalChunks: 2, expiresAt: '2099-01-01' });
			await new Promise<void>((_resolve, reject) =>
				signal.addEventListener(
					'abort',
					() => {
						aborted = true;
						reject(signal.reason);
					},
					{ once: true }
				)
			);
		}
	});
	await queue.enqueue([new File(['contents'], 'file.txt')], { folderUuid: 'folder' });
	const expiry = createSessionExpiry(() => ({
		pathname: '/uploads',
		search: '',
		replace: () => {
			assert.equal(aborted, true);
			assert.equal(tasks[0].status, 'paused');
			const recovered = restoreUploads(checkpoint)[0];
			assert.equal(recovered.sessionUuid, 'saved-session');
			assert.equal(recovered.destination.folderUuid, 'folder');
			assert.equal(recovered.status, 'awaiting-file');
		}
	}));
	expiry.beforeRedirect(queue.stop);
	expiry.expire();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(attempts, 1);
	assert.equal(tasks[0].status, 'paused');
});

test('protected 401 releases the unread response before signaling expiry', async () => {
	let released = false;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () =>
			new Response(
				new ReadableStream({
					cancel() {
						released = true;
					}
				}),
				{ status: 401 }
			)
	});
	client.use(
		sessionMiddleware(() => {
			assert.equal(released, true);
		})
	);
	await assert.rejects(client.GET('/api/v1/users/me'), SessionExpiredError);
});
