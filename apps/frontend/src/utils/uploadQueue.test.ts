import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UploadTask } from '@/store/uploads';
import { UploadRequestError } from './upload';
import { createUploadQueue } from './uploadQueue';
import { fingerprintFile, matchesUpload, restoreUploads, serializeUploads } from './uploadRecovery';

test('one scheduler bounds simultaneous enqueue calls, skips cancelled queued files, releases completed files', async () => {
	let tasks: UploadTask[] = [];
	const releases: (() => void)[] = [];
	let active = 0;
	let peak = 0;
	const queue = createUploadQueue({
		get: () => tasks,
		set: next => {
			tasks = next;
		},
		persist: () => {},
		refresh: () => {},
		transfer: async ({ signal }) => {
			active++;
			peak = Math.max(peak, active);
			await new Promise<void>((resolve, reject) => {
				releases.push(resolve);
				signal.addEventListener('abort', () => reject(signal.reason), { once: true });
			});
			active--;
		}
	});
	await Promise.all([
		queue.enqueue(Array.from({ length: 4 }, (_, i) => new File(['a'], `a${i}.txt`))),
		queue.enqueue([new File(['b'], 'b.txt')])
	]);
	assert.equal(peak, 3);
	await queue.cancel(tasks[3].id);
	assert.equal(tasks[3].status, 'cancelled');
	for (let i = 0; i < 4; i++) {
		releases[i]();
		await new Promise(resolve => setTimeout(resolve, 0));
	}
	assert.equal(tasks.filter(task => task.status === 'completed').length, 4);
	assert.ok(tasks.every(task => !task.file));
	assert.equal(peak, 3);
});

test('checkpoints exclude file contents and restore destinations, session IDs and matching identity', async () => {
	const file = new File(['secret file contents'], 'same.txt', { lastModified: 123 });
	const fingerprint = await fingerprintFile(file);
	const task: UploadTask = {
		id: 'id',
		file,
		name: file.name,
		size: file.size,
		lastModified: file.lastModified,
		fingerprint,
		destination: { folderUuid: 'folder' },
		sessionUuid: 'session',
		totalChunks: 4,
		expiresAt: '2099-01-01',
		chunkSize: 5,
		status: 'uploading',
		percent: 60,
		speed: 99
	};
	const serialized = serializeUploads([task]);
	assert.ok(!serialized.includes('secret file contents'));
	const [restored] = restoreUploads(serialized);
	assert.equal(restored.file, undefined);
	assert.equal(restored.status, 'awaiting-file');
	assert.deepEqual(restored.destination, { folderUuid: 'folder' });
	assert.equal(restored.sessionUuid, 'session');
	assert.equal(restored.totalChunks, 4);
	assert.equal(restored.expiresAt, '2099-01-01');
	assert.ok(matchesUpload(restored, file, fingerprint));
	assert.equal(
		matchesUpload(restored, new File(['different'], 'same.txt', { lastModified: 123 }), fingerprint),
		false
	);
	assert.throws(() => restoreUploads('[{"id":"malformed"}]'));
});

test('retry resumes the existing session, while a lost session-creation response is not replayed', async () => {
	for (const sessionCreated of [true, false]) {
		let tasks: UploadTask[] = [];
		let attempts = 0;
		let finish: () => void = () => {};
		const done = new Promise<void>(resolve => {
			finish = resolve;
		});
		const queue = createUploadQueue({
			get: () => tasks,
			set: next => {
				tasks = next;
				if (tasks.some(task => ['failed', 'completed'].includes(task.status))) finish();
			},
			persist: () => {},
			refresh: () => {},
			transfer: async ({ sessionUuid, onSession }) => {
				attempts++;
				if (attempts === 1) {
					if (sessionCreated)
						onSession({ sessionUuid: 'durable-session', totalChunks: 1, expiresAt: '2099-01-01' });
					throw new UploadRequestError('Lost connection', 0);
				}
				assert.equal(sessionUuid, 'durable-session');
			}
		});
		await queue.enqueue([new File(['payload'], 'file.txt')]);
		await done;
		assert.equal(attempts, sessionCreated ? 2 : 1);
		assert.equal(tasks[0].status, sessionCreated ? 'completed' : 'failed');
	}
});

test('rapid pause and resume waits for the aborted worker and retains the session', async () => {
	let tasks: UploadTask[] = [];
	let attempts = 0;
	let active = 0;
	let peak = 0;
	let release: () => void = () => {};
	const queue = createUploadQueue({
		get: () => tasks,
		set: next => {
			tasks = next;
		},
		persist: () => {},
		refresh: () => {},
		transfer: async ({ signal, sessionUuid, onSession }) => {
			attempts++;
			active++;
			peak = Math.max(peak, active);
			try {
				if (attempts === 1) onSession({ sessionUuid: 'retained', totalChunks: 1, expiresAt: '2099-01-01' });
				else assert.equal(sessionUuid, 'retained');
				await new Promise<void>((resolve, reject) => {
					release = resolve;
					signal.addEventListener('abort', () => reject(signal.reason), { once: true });
				});
			} finally {
				active--;
			}
		}
	});
	await queue.enqueue([new File(['data'], 'file.txt')]);
	await new Promise(resolve => setTimeout(resolve, 0));
	queue.pause(tasks[0].id);
	queue.resume(tasks[0].id);
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(attempts, 2);
	assert.equal(peak, 1);
	release();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(tasks[0].status, 'completed');
});

test('processing releases transfer slots and each completion refreshes while other files remain active', async () => {
	let refreshes = 0;
	let tasks: UploadTask[] = [];
	const processing: (() => void)[] = [];
	const finish: (() => void)[] = [];
	let started = 0;
	const queue = createUploadQueue({
		get: () => tasks,
		set: next => {
			tasks = next;
		},
		persist: () => {},
		refresh: () => {
			refreshes++;
		},
		transfer: async ({ onAssembling, signal }) => {
			started++;
			processing.push(() => onAssembling());
			await new Promise<void>((resolve, reject) => {
				finish.push(resolve);
				signal.addEventListener('abort', () => reject(signal.reason), { once: true });
			});
		}
	});
	await queue.enqueue(Array.from({ length: 5 }, (_, i) => new File(['x'], `file${i}`)));
	assert.equal(started, 3);
	processing[0]();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(started, 4);
	assert.equal(tasks[0].status, 'assembling');
	assert.equal(tasks[0].percent, 100);
	processing[0]();
	assert.equal(started, 4);
	processing[1]();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(started, 5);
	finish[0]();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(tasks[0].status, 'completed');
	assert.equal(refreshes, 1);
	assert.ok(tasks.slice(1).some(task => task.status === 'uploading'));
	queue.stop();
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.ok(tasks.slice(1).every(task => task.status === 'paused'));
});

test('older checkpoints retain their chunk size without requiring new session metadata', () => {
	const [restored] = restoreUploads(
		JSON.stringify([
			{
				id: 'legacy',
				name: 'old',
				size: 12,
				lastModified: 0,
				fingerprint: 'hash',
				chunkSize: 5 * 1024 * 1024,
				sessionUuid: 'old-session',
				destination: {}
			}
		])
	);
	assert.equal(restored.chunkSize, 5 * 1024 * 1024);
	assert.equal(restored.totalChunks, undefined);
	assert.equal(restored.expiresAt, undefined);
});

test('each insertion and cancellation persists just its checkpoint, runtime status changes persist nothing', async () => {
	let tasks: UploadTask[] = [];
	const checkpoints: UploadTask[] = [];
	const queue = createUploadQueue({
		get: () => tasks,
		set: next => {
			tasks = next;
		},
		persist: task => checkpoints.push(task),
		refresh: () => {},
		transfer: () => new Promise<void>(() => {})
	});
	await queue.enqueue(Array.from({ length: 100 }, (_, i) => new File(['a'], String(i))));
	assert.deepEqual(
		checkpoints.map(task => task.id),
		tasks.map(task => task.id)
	);
	queue.pause(tasks[4].id);
	queue.resume(tasks[4].id);
	await queue.cancel(tasks[5].id);
	queue.stop();
	assert.deepEqual(checkpoints.slice(100), [tasks[5]]);
	assert.equal(tasks[5].status, 'cancelled');
});

test('guest transfers skip hashing and proceed during bounded preview work, ignoring late cancellation', async () => {
	let tasks: UploadTask[] = [];
	const pending = Promise.withResolvers<Blob>();
	let previews = 0;
	let transfers = 0;
	const queue = createUploadQueue({
		guest: true,
		get: () => tasks,
		set: next => {
			tasks = next;
		},
		persist: () => {},
		refresh: () => {},
		thumbnail: () => {
			previews++;
			return pending.promise;
		},
		transfer: () => {
			transfers++;
			return new Promise<void>(() => {});
		}
	});
	const file = new File(['x'], 'x.png', { type: 'image/png' });
	file.arrayBuffer = () => Promise.reject(new Error('unexpected guest hash'));
	await queue.enqueue([file, file]);
	assert.equal(transfers, 2);
	assert.equal(previews, 1);
	await queue.cancel(tasks[0].id);
	pending.resolve(new Blob());
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.equal(tasks[0].thumbnail, undefined);
	assert.ok(tasks[1].thumbnail);
	queue.stop();
});

test('bulk controls cover files still being fingerprinted without affecting later selections', async () => {
	let tasks: UploadTask[] = [];
	const queue = createUploadQueue({
		get: () => tasks,
		set: next => {
			tasks = next;
		},
		persist: () => {},
		refresh: () => {},
		transfer: async () => {}
	});
	const files = [new File(['one'], 'duplicate.txt'), new File(['two'], 'duplicate.txt')];
	const pending = queue.enqueue(files);
	queue.applyToAll('pause');
	await pending;
	assert.deepEqual(
		tasks.map(task => task.status),
		['paused', 'paused']
	);
	assert.equal(tasks[0].batchId, tasks[1].batchId);
	assert.notEqual(tasks[0].id, tasks[1].id);
	const more = queue.enqueue(files);
	queue.applyToAll('cancel');
	await more;
	assert.deepEqual(
		tasks.map(task => task.status),
		['cancelled', 'cancelled']
	);
	await queue.enqueue([files[0]]);
	assert.notEqual(tasks[2].batchId, tasks[0].batchId);
	assert.notEqual(tasks[2].status, 'paused');
});
