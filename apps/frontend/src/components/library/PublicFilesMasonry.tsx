import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { Masonry } from '@/components/ui/Masonry';
import { useMaxColumns } from '@/hooks/useMaxColumns';
import type { paths } from '@/utils/openapiSchema';
import { thumbnailURL } from '@/utils/publicMedia';
import { File } from 'lucide-react';
import { useState } from 'react';

type PublicFile =
	paths['/api/v1/folders/public/{shareIdentifier}/files']['get']['responses'][200]['content']['application/json']['results'][number];

function PublicFileItem({ data: file }: { data: PublicFile }) {
	const [failedSource, setFailedSource] = useState<string>();
	const metadata = file.fileMetadata;
	const source = thumbnailURL(file);
	const thumbnail = source !== failedSource && metadata?.thumbnailWidth && metadata.thumbnailHeight;
	return (
		<a
			href={`${import.meta.env.VITE_BASE_API_URL}/${file.filename}`}
			target="_blank"
			rel="noopener noreferrer"
			aria-label={`Open ${file.filename} in a new tab`}
			className="block overflow-hidden outline-1 outline-white/10 focus-visible:outline-2 focus-visible:outline-accent"
		>
			{thumbnail ? (
				<img
					src={source}
					width={metadata.thumbnailWidth ?? undefined}
					height={metadata.thumbnailHeight ?? undefined}
					alt={file.filename}
					loading="lazy"
					className="h-auto w-full"
					onError={() => setFailedSource(source)}
				/>
			) : (
				<span className="flex min-h-32 flex-col items-center justify-center gap-3 bg-card/40 p-4 text-center text-sm text-default">
					<File aria-hidden size={32} />
					<span className="w-full break-words">{file.filename}</span>
				</span>
			)}
		</a>
	);
}

export function PublicFilesMasonry({ files }: { files: PublicFile[] }) {
	const maxColumns = useMaxColumns();
	return (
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
	);
}
