import { useViewer } from '@/hooks/useViewer';
import { type QueueRuntime, UploadQueueContext } from '@/store/uploadQueueContext';
import { uploadsQueueAtom } from '@/store/uploads';
import { beforeSessionRedirect } from '@/utils/sessionExpiry';
import { type UploadDestination, transferGuestUpload } from '@/utils/upload';
import { createUploadQueue } from '@/utils/uploadQueue';
import { restoreUploads, serializeUploads } from '@/utils/uploadRecovery';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useStore } from 'jotai';
import { type PropsWithChildren, createElement, useCallback, useContext, useEffect, useState } from 'react';
import { toast } from 'sonner';

type Store = ReturnType<typeof useStore>;

function createRuntime(store: Store, client: QueryClient, guest: boolean): QueueRuntime {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let storageWarning = false;
	const saved = new Map<string, string | undefined>();
	const queue = createUploadQueue({
		get: () => store.get(uploadsQueueAtom),
		set: tasks => store.set(uploadsQueueAtom, tasks),
		transfer: guest ? transferGuestUpload : undefined,
		persist: () => {
			const owner = entry.owner;
			if (guest || !owner) return;
			try {
				for (const task of store.get(uploadsQueueAtom)) {
					const key = `chibi.uploads.v2.${owner}.${task.id}`;
					if (['completed', 'cancelled'].includes(task.status)) {
						localStorage.removeItem(key);
						saved.delete(key);
					} else {
						const checkpoint = serializeUploads([task]);
						if (saved.get(key) === checkpoint) continue;
						localStorage.setItem(key, checkpoint);
						saved.set(key, checkpoint);
					}
				}
			} catch {
				if (!storageWarning) {
					storageWarning = true;
					toast.warning('Uploads work, but this browser could not save reload recovery information.');
				}
			}
		},
		refresh: () => {
			if (guest || timer) return;
			timer = setTimeout(() => {
				timer = undefined;
				void client.invalidateQueries({ queryKey: ['library'] });
			}, 300);
		}
	});
	const entry: QueueRuntime = { queue };
	return entry;
}
export function useUploadQueue() {
	const context = useContext(UploadQueueContext);
	if (!context) throw new Error('Upload controls must be inside UploadQueueProvider.');
	const { runtime, owner, isReady } = context;
	const enqueue = useCallback(
		async (files: File[], destination: UploadDestination = {}, recoveryId?: string) => {
			// A picker can finish after navigation or an account switch. Never enqueue for
			// a stale owner, even if the callback was captured while controls were enabled.
			if (!isReady || !owner || runtime.owner !== owner) return;
			try {
				await runtime.queue.enqueue(files, destination, recoveryId);
			} catch (error) {
				toast.error(error instanceof Error ? error.message : 'Unable to read files.');
			}
		},
		[runtime, owner, isReady]
	);
	return { ...runtime.queue, enqueue, isReady };
}

// One runtime owns initialization, recovery and controls across home and dashboard navigation.
export function UploadQueueProvider({ children, guest = false }: PropsWithChildren<{ guest?: boolean }>) {
	const store = useStore();
	const client = useQueryClient();
	const [runtime] = useState(() => createRuntime(store, client, guest));
	const [readyOwner, setReadyOwner] = useState<string>();
	const user = useViewer();
	const owner = guest ? 'anonymous' : user?.uuid;
	useEffect(() => {
		if (!owner) return;
		const entry = runtime;
		entry.owner = owner;
		try {
			const tasks = (guest ? [] : Object.keys(localStorage))
				.filter(key => key.startsWith(`chibi.uploads.v2.${owner}.`))
				.flatMap(key => {
					try {
						return restoreUploads(localStorage.getItem(key));
					} catch {
						toast.warning('One saved upload could not be restored. Select that file to start again.');
						return [];
					}
				});
			store.set(uploadsQueueAtom, tasks);
		} catch {
			toast.warning('Saved uploads could not be restored. Select your files to start again.');
		}
		setReadyOwner(owner);
		const online = () => {
			for (const task of store.get(uploadsQueueAtom)) if (task.status === 'retrying') entry.queue.resume(task.id);
		};
		const unloading = (event: BeforeUnloadEvent) => {
			if (store.get(uploadsQueueAtom).some(task => ['queued', 'uploading', 'retrying'].includes(task.status))) {
				event.preventDefault();
				event.returnValue = '';
			}
		};
		const unsubscribeExpiry = beforeSessionRedirect(() => entry.queue.stop());
		window.addEventListener('online', online);
		window.addEventListener('beforeunload', unloading);
		return () => {
			unsubscribeExpiry();
			setReadyOwner(undefined);
			entry.queue.stop();
			entry.owner = undefined;
			store.set(uploadsQueueAtom, []);
			window.removeEventListener('online', online);
			window.removeEventListener('beforeunload', unloading);
		};
	}, [owner, store, runtime, guest]);
	const isReady = Boolean(owner && readyOwner === owner && (guest || user?.permissions.canUploadFiles));
	return createElement(UploadQueueContext.Provider, { value: { runtime, owner, isReady } }, children);
}
