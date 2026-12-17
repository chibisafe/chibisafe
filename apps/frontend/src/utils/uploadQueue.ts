import { openAPIClient, publicAPIClient } from '@/lib/openAPIClient';
import type { UploadTask } from '@/store/uploads';
import {
	DEFAULT_UPLOAD_CHUNK_SIZE,
	type UploadDestination,
	guestUploadHeaders,
	isRetryableUploadError,
	transferUpload
} from '@/utils/upload';
import { fingerprintFile, matchesUpload } from '@/utils/uploadRecovery';
import { createUploadThumbnail, uploadMediaKind } from '@/utils/uploadThumbnail';
import { ulid } from 'ulid';
import { canCancel, canPause, canResume } from './uploadProgress';

export const UPLOAD_CONCURRENCY = 3;
const activeStates = ['uploading', 'assembling', 'retrying'];
export function uploadDelay(milliseconds: number, signal: AbortSignal) {
	return new Promise<void>((resolve, reject) => {
		const abort = () => {
			clearTimeout(timer);
			signal.removeEventListener('abort', abort);
			reject(signal.reason);
		};
		const timer = setTimeout(() => {
			signal.removeEventListener('abort', abort);
			resolve();
		}, milliseconds);
		if (signal.aborted) abort();
		else signal.addEventListener('abort', abort, { once: true });
	});
}

export function createUploadQueue({
	get,
	set,
	persist,
	refresh,
	guest = false,
	thumbnail = createUploadThumbnail,
	transfer = transferUpload
}: {
	get: () => UploadTask[];
	set: (tasks: UploadTask[]) => void;
	persist: (task: UploadTask) => void;
	refresh: () => void;
	guest?: boolean;
	thumbnail?: typeof createUploadThumbnail;
	transfer?: (...args: Parameters<typeof transferUpload>) => ReturnType<typeof transferUpload> | Promise<void>;
}) {
	const controllers = new Map<string, AbortController>();
	const transfers = new Set<string>();
	let generation = 0;
	let adding = Promise.resolve();
	const update = (id: string, patch: Partial<UploadTask>) => {
		const tasks = get();
		const index = tasks.findIndex(task => task.id === id);
		if (index < 0) return;
		const previous = tasks[index];
		const next = { ...previous, ...patch };
		set(tasks.with(index, next));
		if (
			previous.sessionUuid !== next.sessionUuid ||
			previous.totalChunks !== next.totalChunks ||
			previous.expiresAt !== next.expiresAt ||
			(previous.status !== next.status && (next.status === 'completed' || next.status === 'cancelled'))
		)
			persist(next);
	};
	const pump = () => {
		for (const task of get()) {
			if (transfers.size >= UPLOAD_CONCURRENCY) break;
			if (task.status === 'queued' && task.file && !controllers.has(task.id)) void run(task.id);
		}
	};
	async function run(id: string) {
		const task = get().find(task => task.id === id);
		if (!task?.file) return;
		const file = task.file;
		const controller = new AbortController();
		const { signal } = controller;
		const currentGeneration = generation;
		controllers.set(id, controller);
		transfers.add(id);
		let succeeded = false;
		try {
			const execute = async () => {
				for (let attempt = 0; ; attempt++) {
					signal.throwIfAborted();
					if (typeof navigator !== 'undefined' && !navigator.onLine)
						update(id, { status: 'retrying', error: 'Offline. Waiting for a connection…', speed: 0 });
					await waitUntilOnline(signal);
					update(id, { status: 'uploading', error: undefined });
					try {
						const current = get().find(item => item.id === id);
						const result = await transfer({
							files: [file],
							destination: task.destination,
							chunkSize: task.chunkSize,
							sessionUuid: current?.sessionUuid,
							sessionToken: current?.sessionToken,
							signal,
							onSession: ({ sessionUuid, sessionToken, totalChunks, expiresAt }) => {
								if (!signal.aborted) update(id, { sessionUuid, sessionToken, totalChunks, expiresAt });
							},
							onProgress: progress => {
								if (!signal.aborted) update(id, { ...progress, progressAt: Date.now() });
							},
							onAssembling: error => {
								if (signal.aborted) return;
								update(id, {
									status: 'assembling',
									percent: 100,
									transferredPercent: 100,
									speed: 0,
									error
								});
								if (transfers.delete(id)) pump();
							}
						});
						signal.throwIfAborted();
						update(id, {
							...result,
							status: 'completed',
							percent: 100,
							transferredPercent: 100,
							speed: 0,
							file: undefined
						});
						succeeded = true;
						break;
					} catch (error) {
						signal.throwIfAborted();
						// A lost session-creation/direct-upload response cannot safely be replayed without backend idempotency.
						if (
							attempt >= 4 ||
							!get().find(item => item.id === id)?.sessionUuid ||
							!isRetryableUploadError(error)
						)
							throw error;
						update(id, {
							status: 'retrying',
							speed: 0,
							error: 'Connection interrupted. Retrying automatically…'
						});
						await waitUntilOnline(signal);
						await uploadDelay(Math.min(30_000, 1000 * 2 ** attempt) + Math.random() * 500, signal);
					}
				}
			};
			if (typeof navigator !== 'undefined' && navigator.locks) {
				await navigator.locks.request(
					`chibi-upload-${id}`,
					{ mode: 'exclusive', ifAvailable: true },
					async lock => {
						if (!lock)
							throw new Error('This upload is active in another tab. Resume here after it stops there.');
						await execute();
					}
				);
			} else await execute();
		} catch (error) {
			if (!signal.aborted)
				update(id, {
					status: 'failed',
					speed: 0,
					error:
						!get().find(task => task.id === id)?.sessionUuid && isRetryableUploadError(error)
							? 'The request could not be confirmed. Check your uploads before retrying; the server may have accepted it.'
							: error instanceof Error
								? error.message
								: 'Upload failed.'
				});
		} finally {
			if (controllers.get(id) === controller) {
				controllers.delete(id);
				transfers.delete(id);
			}
			if (currentGeneration === generation) {
				pump();
				if (succeeded) refresh();
			}
		}
	}
	// Serialize decodes and queue only IDs so finished transfers can release their files.
	let previews = Promise.resolve();
	function schedulePreview(id: string, currentGeneration: number) {
		previews = previews
			.then(async () => {
				if (currentGeneration !== generation) return;
				const file = get().find(task => task.id === id)?.file;
				if (!file) return;
				const preview = await thumbnail(file);
				if (!preview || currentGeneration !== generation) return;
				const task = get().find(task => task.id === id);
				if (task && !['cancelling', 'cancelled'].includes(task.status)) update(id, { thumbnail: preview });
			})
			.catch(() => undefined);
	}
	// Reading fingerprints is asynchronous. Bulk actions also cover the rest of a
	// selection, without changing the initial state of later picker selections.
	const selections = new Set<{ paused: boolean; cancelled: boolean }>();
	function applyToAll(action: 'pause' | 'resume' | 'cancel') {
		for (const selection of selections) {
			if (action === 'cancel') selection.cancelled = true;
			else if (!guest) selection.paused = action === 'pause';
		}
		for (const task of get()) {
			if (action === 'pause' && canPause(task, guest)) pause(task.id);
			if (action === 'resume' && canResume(task)) resume(task.id);
			if (action === 'cancel' && canCancel(task)) void cancel(task.id);
		}
	}
	function enqueue(files: File[], destination: UploadDestination = {}, recoveryId?: string) {
		const currentGeneration = generation;
		const selection = { paused: false, cancelled: false };
		selections.add(selection);
		const job = adding
			.then(async () => {
				const previous = get().find(task => task.status !== 'completed' && task.status !== 'cancelled');
				const batchId = previous ? previous.batchId : ulid();
				for (const file of files) {
					if (selection.cancelled || generation !== currentGeneration) return;
					const fingerprint = guest ? '' : await fingerprintFile(file);
					if (selection.cancelled || generation !== currentGeneration) return;
					const existing = get().find(
						task =>
							(recoveryId
								? task.id === recoveryId
								: task.status === 'awaiting-file' &&
									task.destination.folderUuid === destination.folderUuid &&
									task.destination.tagUuid === destination.tagUuid) &&
							matchesUpload(task, file, fingerprint)
					);
					if (recoveryId && !existing)
						throw new Error(
							'This is not the original file. Select the same file with its original name and modification date.'
						);
					const id = existing?.id ?? ulid();
					const status = selection.paused ? 'paused' : 'queued';
					if (existing) update(existing.id, { file, mimeType: file.type, status, error: undefined });
					else {
						const task: UploadTask = {
							batchId,
							id,
							name: file.name,
							size: file.size,
							lastModified: file.lastModified,
							fingerprint,
							file,
							mimeType: file.type,
							destination,
							chunkSize: DEFAULT_UPLOAD_CHUNK_SIZE,
							status,
							percent: 0,
							speed: 0
						};
						set([...get(), task]);
						persist(task);
					}
					pump();
					if (uploadMediaKind(file.name, file.type)) schedulePreview(id, currentGeneration);
				}
			})
			.finally(() => selections.delete(selection));
		adding = job.catch(() => undefined);
		return job;
	}
	function pause(id: string) {
		const task = get().find(task => task.id === id);
		if (!task || task.status === 'assembling') return;
		controllers.get(id)?.abort();
		update(id, { status: 'paused', speed: 0, error: undefined });
	}
	function resume(id: string) {
		const task = get().find(task => task.id === id);
		if (!task || !['paused', 'failed', 'retrying'].includes(task.status)) return;
		update(id, { status: task.file ? 'queued' : 'awaiting-file', error: undefined });
		pump();
	}
	async function cancel(id: string) {
		const task = get().find(task => task.id === id);
		if (!task || task.status === 'assembling') return;
		controllers.get(id)?.abort();
		update(id, { status: 'cancelling', speed: 0 });
		if (task.sessionUuid) {
			try {
				const client = task.sessionToken ? publicAPIClient : openAPIClient;
				const { error, response } = await client.DELETE('/api/v1/upload-sessions/{uuid}', {
					params: { path: { uuid: task.sessionUuid } },
					headers: task.sessionToken ? guestUploadHeaders(task.sessionToken) : undefined,
					signal: AbortSignal.timeout(30_000)
				});
				if (error && response.status !== 404) throw new Error(error.message);
			} catch {
				update(id, {
					status: 'failed',
					error: 'Stopped locally, but server cleanup failed. Cancel again to retry cleanup.'
				});
				return;
			}
		}
		update(id, { status: 'cancelled', file: undefined });
	}
	function stop() {
		generation++;
		for (const controller of controllers.values()) controller.abort();
		controllers.clear();
		transfers.clear();
		set(
			get().map(task =>
				activeStates.includes(task.status) || task.status === 'queued'
					? { ...task, status: 'paused', speed: 0 }
					: task
			)
		);
	}
	async function restart(id: string) {
		const task = get().find(task => task.id === id);
		if (!task?.file || task.status !== 'failed') return;
		await cancel(id);
		if (get().find(item => item.id === id)?.status === 'cancelled') await enqueue([task.file], task.destination);
	}
	return { enqueue, applyToAll, pause, resume, cancel, restart, stop, pump };
}

function waitUntilOnline(signal: AbortSignal) {
	if (typeof window === 'undefined' || navigator.onLine) return Promise.resolve();
	return new Promise<void>((resolve, reject) => {
		const cleanup = () => {
			window.removeEventListener('online', online);
			signal.removeEventListener('abort', abort);
		};
		const online = () => {
			cleanup();
			resolve();
		};
		const abort = () => {
			cleanup();
			reject(signal.reason);
		};
		window.addEventListener('online', online, { once: true });
		if (signal.aborted) abort();
		else signal.addEventListener('abort', abort, { once: true });
	});
}
