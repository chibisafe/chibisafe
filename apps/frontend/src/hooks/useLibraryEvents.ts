import { publicAPIClient } from '@/lib/openAPIClient';
import { UploadQueueContext } from '@/store/uploadQueueContext';
import { uploadsQueueAtom } from '@/store/uploads';
import { beforeSessionRedirect, expireBrowserSession } from '@/utils/sessionExpiry';
import { createSessionProbe } from '@/utils/sessionProbe';
import { parseCompletedUpload } from '@/utils/uploadResult';
import { useStore } from 'jotai';
import { useContext, useEffect, useRef } from 'react';
import { toast } from 'sonner';
export function useLibraryEvents({ probeOnError }: { probeOnError: boolean }) {
	const { owner, runtime } = useContext(UploadQueueContext) ?? {};
	const store = useStore();
	const shouldProbe = useRef(probeOnError);
	useEffect(() => {
		shouldProbe.current = probeOnError;
	}, [probeOnError]);
	useEffect(() => {
		if (!owner || !runtime) return;
		const stream = new EventSource('/api/v1/sse', { withCredentials: true });
		const controller = new AbortController();
		const probe = createSessionProbe(async () => {
			const { response } = await publicAPIClient.GET('/api/v1/users/me', {
				signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)])
			});
			return response.status !== 401;
		}, expireBrowserSession);
		const unsubscribeExpiry = beforeSessionRedirect(() => {
			stream.close();
			probe.stop();
			controller.abort();
		});
		const options = { signal: controller.signal };
		stream.addEventListener(
			'error',
			() => {
				if (shouldProbe.current) void probe.check();
			},
			options
		);
		const refresh = () => {
			if (runtime.owner === owner) runtime.refresh.schedule();
		};
		const completed = (event: MessageEvent<string>) => {
			if (runtime.owner !== owner) return;
			try {
				const result = parseCompletedUpload(JSON.parse(event.data));
				if (result)
					store.set(uploadsQueueAtom, tasks =>
						tasks.map(task =>
							task.sessionUuid === result.sessionUuid
								? { ...task, storedFilename: result.filename, fileUuid: result.fileUuid }
								: task
						)
					);
			} catch {
				/* Malformed events must not interrupt the event stream. */
			}
			refresh();
		};
		const failed = () => {
			toast.error('File processing failed. Check the upload queue or retry thumbnail generation.');
			refresh();
		};
		stream.addEventListener('file.postProcessing.completed', refresh, options);
		stream.addEventListener('upload.session.completed', completed, options);
		stream.addEventListener('file.postProcessing.failed', failed, options);
		return () => {
			unsubscribeExpiry();
			probe.stop();
			controller.abort();
			stream.close();
		};
	}, [owner, runtime, store]);
}
