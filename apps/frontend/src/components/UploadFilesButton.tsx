'use client';

import { Button } from '@/components/ui/Button';
import { useUploadQueue } from '@/hooks/useUploadQueue';
import { UploadIcon } from 'lucide-react';
import { FileTrigger } from 'react-aria-components';

export function UploadFilesButton({
	tagUuid,
	folderUuid,
	isDisabled = false
}: {
	readonly tagUuid?: string;
	readonly folderUuid?: string;
	readonly isDisabled?: boolean;
}) {
	const { enqueue, isReady } = useUploadQueue();
	return (
		<FileTrigger
			allowsMultiple
			onSelect={files => {
				if (files) void enqueue(Array.from(files), { folderUuid, tagUuid });
			}}
		>
			<Button
				static
				isDisabled={isDisabled || !isReady}
				variant="filled"
				className="shrink-0 whitespace-nowrap"
				aria-label="Upload files"
			>
				<UploadIcon aria-hidden data-slot="icon" />
				<span className="hidden sm:inline">Upload files</span>
			</Button>
		</FileTrigger>
	);
}
