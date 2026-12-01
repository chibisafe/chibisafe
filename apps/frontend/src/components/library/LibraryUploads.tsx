import { UploadQueue } from '@/components/library/UploadQueue';
import { useLibraryEvents } from '@/hooks/useLibraryEvents';
import { useUploadQueue } from '@/hooks/useUploadQueue';
import type { UploadDestination } from '@/utils/upload';
import { useEffect } from 'react';

const localPasteTargets = 'input, textarea, select, [role="textbox"], dialog, [role="dialog"], [role="alertdialog"]';

export function LibraryUploads({ folderUuid, tagUuid, isDashboard }: UploadDestination & { isDashboard: boolean }) {
	useLibraryEvents({ probeOnError: isDashboard });
	const { enqueue, isReady } = useUploadQueue();
	useEffect(() => {
		if (!isReady) return;
		const paste = (event: ClipboardEvent) => {
			const clipboard = event.clipboardData;
			if (event.defaultPrevented || !clipboard) return;
			const hasLocalTarget = event
				.composedPath()
				.some(
					target =>
						target instanceof HTMLElement && (target.isContentEditable || target.matches(localPasteTargets))
				);
			if (hasLocalTarget) return;
			const files = clipboard.files.length
				? Array.from(clipboard.files)
				: Array.from(clipboard.items).flatMap(item => {
						const file = item.getAsFile();
						return file ? [file] : [];
					});
			if (!files.length) return;
			const collection =
				event.target instanceof Element &&
				event.target.closest<HTMLElement>('[data-upload-dropzone="collection"][data-focused]');
			const destination = collection
				? { folderUuid: collection.dataset.uploadFolder, tagUuid: collection.dataset.uploadTag }
				: { folderUuid, tagUuid };
			event.preventDefault();
			// React Aria handles paste on focused dropzones too. Only enqueue this file payload once.
			event.stopPropagation();
			void enqueue(files, destination);
		};
		window.addEventListener('paste', paste, true);
		return () => window.removeEventListener('paste', paste, true);
	}, [isReady, enqueue, folderUuid, tagUuid]);
	return <UploadQueue />;
}
