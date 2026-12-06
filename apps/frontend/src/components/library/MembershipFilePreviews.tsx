import { Button } from '@/components/ui/Button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/Tooltip';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { getFileDisplayName } from '@/utils/filesBrowser';
import { thumbnailURL } from '@/utils/publicMedia';
import { File } from 'lucide-react';
import { useId, useState } from 'react';

export function MembershipFilePreviews({
	uuids,
	files
}: {
	uuids: readonly string[];
	files: readonly FileWithFileMetadata[];
}) {
	const [expanded, setExpanded] = useState(false);
	const listId = useId();
	const visible = expanded ? uuids : uuids.slice(0, 4);
	const byUuid = new Map(files.map(file => [file.uuid, file]));
	return (
		<div>
			<ul id={listId} aria-label="Affected files" className="flex flex-wrap items-center gap-2">
				{visible.map(uuid => (
					<li key={uuid} className="max-w-full">
						<MembershipFilePreview file={byUuid.get(uuid)} uuid={uuid} />
					</li>
				))}
			</ul>
			{uuids.length > 4 && (
				<Button
					variant="unset"
					className="min-h-10 px-0 text-xs text-default underline underline-offset-4 hover:text-highlight"
					aria-expanded={expanded}
					aria-controls={listId}
					onPress={() => setExpanded(value => !value)}
				>
					{expanded ? 'Show less' : `Show all ${uuids.length} files`}
				</Button>
			)}
		</div>
	);
}

function MembershipFilePreview({ file, uuid }: { file?: FileWithFileMetadata; uuid: string }) {
	const [failedSource, setFailedSource] = useState<string>();
	const name = file ? getFileDisplayName(file) : uuid;
	const source =
		file && !file.quarantineFile && file.fileMetadata?.thumbnailWidth && file.fileMetadata.thumbnailHeight
			? thumbnailURL(file)
			: undefined;
	const showThumbnail = source && source !== failedSource;
	return (
		<Tooltip>
			<TooltipTrigger
				static
				variant="unset"
				aria-label={name}
				className={
					showThumbnail
						? 'size-12 overflow-hidden rounded-md p-0'
						: 'h-12 max-w-full gap-2 rounded-md bg-input px-3 text-xs text-highlight'
				}
			>
				{showThumbnail ? (
					<img
						alt=""
						width={48}
						height={48}
						loading="lazy"
						className="size-12 object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
						src={source}
						onError={() => setFailedSource(source)}
					/>
				) : (
					<>
						<File aria-hidden size={16} className="shrink-0" />
						<span className="max-w-48 truncate">{name}</span>
					</>
				)}
			</TooltipTrigger>
			<TooltipContent className="z-[110] max-w-72 break-words">{name}</TooltipContent>
		</Tooltip>
	);
}
