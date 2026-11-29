import { useUploadQueue } from '@/hooks/useUploadQueue';
import type { UploadDestination } from '@/utils/upload';
import { useEffect, useState } from 'react';
import { DropZone, type DropZoneProps, isFileDropItem } from 'react-aria-components';
import { toast } from 'sonner';
export function CollectionDropzone({
	name,
	destination,
	children,
	page = false,
	...props
}: DropZoneProps & { name: string; destination: UploadDestination; page?: boolean }) {
	const [active, setActive] = useState(false);
	const { enqueue, isReady } = useUploadQueue();
	useEffect(() => {
		if (!page || !isReady) return;
		const outsideDropzone = (event: DragEvent) =>
			!(event.target instanceof Element && event.target.closest('[data-upload-dropzone]'));
		const dragover = (event: DragEvent) => {
			if (!event.dataTransfer?.types.includes('Files') || !outsideDropzone(event)) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = 'copy';
			setActive(true);
		};
		const drop = (event: DragEvent) => {
			setActive(false);
			if (!outsideDropzone(event) || !event.dataTransfer?.files.length) return;
			event.preventDefault();
			void enqueue(Array.from(event.dataTransfer.files), destination);
		};
		const leave = (event: DragEvent) => {
			if (!event.relatedTarget) setActive(false);
		};
		window.addEventListener('dragover', dragover);
		window.addEventListener('drop', drop);
		window.addEventListener('dragleave', leave);
		return () => {
			window.removeEventListener('dragover', dragover);
			window.removeEventListener('drop', drop);
			window.removeEventListener('dragleave', leave);
		};
	}, [page, isReady, enqueue, destination]);
	return (
		<DropZone
			data-upload-dropzone={page ? 'page' : 'collection'}
			data-upload-folder={destination.folderUuid}
			data-upload-tag={destination.tagUuid}
			aria-label={`Upload files to ${name}`}
			{...props}
			isDisabled={!isReady}
			className={page ? 'relative flex min-h-[60vh] min-w-0 flex-col gap-4' : 'relative'}
			onDropEnter={() => setActive(true)}
			onDropExit={() => setActive(false)}
			onDrop={async event => {
				setActive(false);
				try {
					const files = await Promise.all(event.items.filter(isFileDropItem).map(item => item.getFile()));
					void enqueue(files, destination);
				} catch {
					toast.error('Unable to read dropped files.');
				}
			}}
		>
			{values => (
				<>
					{typeof children === 'function' ? children(values) : children}
					{active && (
						<div
							className={`pointer-events-none ${page ? 'fixed inset-4 z-50 rounded-xl border border-accent/50 shadow-floating' : 'absolute inset-0 z-20'} flex items-center justify-center bg-card/95 p-4 text-center`}
						>
							Drop files to upload into {name}
						</div>
					)}
				</>
			)}
		</DropZone>
	);
}
