import { FilesMasonryModal } from '@/components/Masonries/files/FilesMasonryModal';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { Masonry } from '@/components/ui/Masonry';
import { useFilePreviewItems } from '@/hooks/useFilePreviewItems';
import { useMaxColumns } from '@/hooks/useMaxColumns';
import { type FileWithFileMetadata, fileMasonryModalItemAtom } from '@/store/filesMasonry';
import { formatBytes } from '@/utils/file';
import type { FileView } from '@/utils/filesBrowser';
import type { paths } from '@/utils/openapiSchema';
import { thumbnailURL } from '@/utils/publicMedia';
import { Provider, useSetAtom } from 'jotai';
import { File } from 'lucide-react';
import { useMemo, useState } from 'react';

type PublicFile =
	paths['/api/v1/folders/public/{shareIdentifier}/files']['get']['responses'][200]['content']['application/json']['results'][number];

function publicPreview(file: PublicFile): FileWithFileMetadata {
	return {
		...file,
		publicPreview: true,
		isOwner: false,
		quarantineFile: null,
		fileMetadata: file.fileMetadata && {
			...file.fileMetadata,
			originalFilename: null,
			ip: null,
			hash: null,
			source: null,
			sourceCreator: null,
			sourceCreatorUrl: null,
			sourceTitle: null,
			sourceNotes: null,
			sourcePublishedDate: null
		}
	};
}

function PublicFileItem({ data: file, list = false }: { data: PublicFile; list?: boolean }) {
	const preview = useSetAtom(fileMasonryModalItemAtom);
	const [failedSource, setFailedSource] = useState<string>();
	const metadata = file.fileMetadata;
	const source = thumbnailURL(file);
	const thumbnail = source !== failedSource && metadata?.thumbnailWidth && metadata.thumbnailHeight;
	return (
		<a
			href={`${import.meta.env.VITE_BASE_API_URL}/${file.filename}`}
			target="_blank"
			rel="noopener noreferrer"
			aria-label={`Preview ${file.filename}`}
			onClick={event => {
				if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				event.preventDefault();
				preview(file.uuid);
			}}
			className={
				list
					? 'flex items-center gap-3 px-4 py-2 hover:bg-card focus-visible:outline-accent'
					: 'block overflow-hidden outline-1 outline-white/10 focus-visible:outline-2 focus-visible:outline-accent'
			}
		>
			{thumbnail ? (
				<img
					src={source}
					width={metadata.thumbnailWidth ?? undefined}
					height={metadata.thumbnailHeight ?? undefined}
					alt={file.filename}
					loading="lazy"
					className={list ? 'size-11 shrink-0 rounded-lg object-cover' : 'h-auto w-full'}
					onError={() => setFailedSource(source)}
				/>
			) : list ? (
				<File aria-hidden className="size-11 shrink-0 p-2 text-default" />
			) : (
				<span className="flex min-h-32 flex-col items-center justify-center gap-3 bg-card/40 p-4 text-center text-sm text-default">
					<File aria-hidden size={32} />
					<span className="w-full break-words">{file.filename}</span>
				</span>
			)}
			{list && (
				<>
					<span className="min-w-0 flex-1 truncate text-sm text-highlight">{file.filename}</span>
					{metadata && (
						<span className="text-sm text-default tabular-nums">{formatBytes(metadata.size)}</span>
					)}
					<time className="hidden text-sm text-default tabular-nums sm:block" dateTime={file.createdAt}>
						{file.createdAt.slice(0, 10)}
					</time>
				</>
			)}
		</a>
	);
}

export function PublicFilesMasonry({ files, view }: { files: PublicFile[]; view: FileView }) {
	return (
		<Provider>
			<PublicFiles files={files} view={view} />
		</Provider>
	);
}

function PublicFiles({ files, view }: { files: PublicFile[]; view: FileView }) {
	const items = useMemo(() => files.map(publicPreview), [files]);
	useFilePreviewItems(items);
	const maxColumns = useMaxColumns();
	return (
		<>
			{view === 'list' ? (
				<ul aria-label="Shared files" className="divide-y divide-divider/30">
					{files.map(file => (
						<li key={file.uuid}>
							<PublicFileItem data={file} list />
						</li>
					))}
				</ul>
			) : (
				<Masonry
					fallback={<LibrarySkeleton kind="files" />}
					key={files.map(file => file.uuid).join(',')}
					items={files}
					itemKey={file => file.uuid}
					columnWidth={150}
					columnGutter={8}
					maxColumnCount={maxColumns}
					render={PublicFileItem}
					role="list"
				/>
			)}
			<FilesMasonryModal />
		</>
	);
}
