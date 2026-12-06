import { Button } from '@/components/ui/Button';
import { useUploadQueue } from '@/hooks/useUploadQueue';
import { formatBytes } from '@/utils/file';
import { Upload } from 'lucide-react';
import { useId } from 'react';
import { DropZone, FileTrigger, isFileDropItem } from 'react-aria-components';
import { toast } from 'sonner';

export function HomeUploader({
	guest = false,
	maxSize,
	minimalist = false
}: {
	readonly guest?: boolean;
	readonly maxSize?: number;
	readonly minimalist?: boolean;
}) {
	const { enqueue, isReady } = useUploadQueue();
	const Heading = minimalist ? 'h1' : 'h2';
	const headingId = useId();
	const descriptionId = useId();
	const limitId = useId();
	const mib = 1024 ** 2;
	const gib = 1024 ** 3;
	const limitLabel =
		maxSize === undefined
			? undefined
			: maxSize % gib === 0
				? `${maxSize / gib} GiB`
				: maxSize % mib === 0
					? `${maxSize / mib} MiB`
					: formatBytes(maxSize);
	function addFiles(files: File[]) {
		const allowed = maxSize === undefined ? files : files.filter(file => file.size <= maxSize);
		const skipped = files.length - allowed.length;
		if (skipped)
			toast.error(`${skipped} ${skipped === 1 ? 'file exceeds' : 'files exceed'} the ${limitLabel} limit.`);
		if (allowed.length) void enqueue(allowed);
	}
	return (
		<DropZone
			aria-labelledby={headingId}
			aria-describedby={descriptionId}
			data-upload-dropzone="collection"
			isDisabled={!isReady}
			className={`flex min-w-0 flex-col items-center rounded-2xl border border-dashed border-accent/40 px-5 py-8 text-center outline-accent transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 data-drop-target:border-accent data-drop-target:bg-accent/10 motion-reduce:transition-none sm:px-8 ${minimalist ? 'bg-card/85 sm:py-12' : 'bg-accent/5 sm:py-10'}`}
			onDrop={async event => {
				try {
					addFiles(await Promise.all(event.items.filter(isFileDropItem).map(item => item.getFile())));
				} catch {
					toast.error('Unable to read dropped files.');
				}
			}}
		>
			<span className="mb-4 grid size-12 place-items-center rounded-xl bg-accent/10 text-accent">
				<Upload aria-hidden className="size-6" />
			</span>
			<Heading id={headingId} className="text-balance text-xl font-semibold text-highlight">
				Upload files
			</Heading>
			<p id={descriptionId} className="mt-2 text-pretty text-sm text-default">
				{guest ? 'Drop files here to get public links.' : 'Drop files here to add them to your library.'}
			</p>
			<FileTrigger allowsMultiple onSelect={files => files && addFiles(Array.from(files))}>
				<Button
					variant="filled"
					className="mt-5 min-h-11 px-5"
					isDisabled={!isReady}
					aria-describedby={limitLabel ? limitId : undefined}
				>
					Choose files
				</Button>
			</FileTrigger>
			{limitLabel && (
				<p id={limitId} className="mt-3 text-xs text-default">
					Up to {limitLabel} per file
				</p>
			)}
		</DropZone>
	);
}
