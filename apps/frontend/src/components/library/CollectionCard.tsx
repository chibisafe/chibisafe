import { FileThumbnailImage } from '@/components/Masonries/files/FileThumbnailImage';
import { FileThumbnailVideo } from '@/components/Masonries/files/FileThumbnailVideo';
import { FolderEditDialog } from '@/components/dialogs/folders/FolderEditDialog';
import { TagEditDialog } from '@/components/dialogs/tags/TagEditDialog';
import { CollectionDropzone } from '@/components/library/CollectionDropzone';
import { CardSelectionCheckbox, SelectableCard } from '@/components/library/SelectableCard';
import { Button } from '@/components/ui/Button';
import {
	type FolderWithFilesCountAndCoverImage,
	folderMasonrySelectionActiveAtom,
	folderMasonrySelectionAtom
} from '@/store/foldersMasonry';
import {
	type TagWithFilesCountAndCoverImage,
	tagMasonrySelectionActiveAtom,
	tagMasonrySelectionAtom
} from '@/store/tagsMasonry';
import { thumbnailURL } from '@/utils/publicMedia';
import { Link } from '@tanstack/react-router';
import { useAtom, useAtomValue } from 'jotai';
import { EyeOff, File } from 'lucide-react';
import { useFocusRing, useHover } from 'react-aria';
import { twMerge } from 'tailwind-merge';

type CollectionCardProps =
	| { kind: 'folders'; data: FolderWithFilesCountAndCoverImage }
	| { kind: 'tags'; data: TagWithFilesCountAndCoverImage };

export function CollectionCard(props: CollectionCardProps) {
	const { kind, data } = props;
	const [selection, setSelection] = useAtom(
		kind === 'folders' ? folderMasonrySelectionAtom : tagMasonrySelectionAtom
	);
	const isSelectionActive = useAtomValue(
		kind === 'folders' ? folderMasonrySelectionActiveAtom : tagMasonrySelectionActiveAtom
	);
	const isSelected = selection.includes(data.uuid);
	const canManage = props.kind === 'tags' || props.data.isOwner;
	const isNSFW = props.kind === 'folders' && props.data.isNSFW;
	const cover = data.coverImage;
	const metadata = cover?.fileMetadata;
	const isImage = metadata?.mimeType?.startsWith('image/');
	const isVideo = metadata?.mimeType?.startsWith('video/');
	const canPreviewVideo = kind === 'tags' && isVideo;

	const { hoverProps, isHovered } = useHover({ isDisabled: !canPreviewVideo });
	const { focusProps, isFocusVisible } = useFocusRing({ within: true });
	function select(selected: boolean) {
		setSelection(current => {
			const index = current.indexOf(data.uuid);
			if (selected && index === -1) current.push(data.uuid);
			if (!selected && index !== -1) current.splice(index, 1);
		});
	}

	return (
		<CollectionDropzone
			name={data.name}
			destination={kind === 'folders' ? { folderUuid: data.uuid } : { tagUuid: data.uuid }}
		>
			<SelectableCard isSelected={isSelected}>
				<div
					{...hoverProps}
					{...focusProps}
					className="group relative flex w-full overflow-hidden outline-0 after:pointer-events-none after:absolute after:inset-0 after:bg-gradient-to-t after:from-neutral-500/80 after:via-neutral-500/40 after:via-30% after:content-[''] dark:after:from-neutral-900/80 dark:after:via-neutral-900/40"
				>
					<div
						className={twMerge(
							'pointer-events-none absolute bottom-0 left-4 right-4 z-10 select-none transition-transform duration-200 ease-out motion-reduce:transition-none',
							canManage &&
								'-translate-y-14 [@media(hover:hover)]:translate-y-0 [@media(hover:hover)]:group-hover:-translate-y-14 [@media(hover:hover)]:group-has-[:focus-visible]:-translate-y-14'
						)}
					>
						<div
							className="mb-2 line-clamp-2 break-words text-xl font-semibold text-white"
							title={data.name}
						>
							{data.name}
						</div>
						<div className="mb-4 text-white">{data.filesCount} files</div>
					</div>
					<Link
						aria-label={`Open ${data.name}`}
						className={twMerge('absolute inset-0 z-10', isSelectionActive && 'pointer-events-none hidden')}
						to={kind === 'folders' ? '/folders/$uuid' : '/tags/$uuid'}
						params={{ uuid: data.uuid }}
					/>
					<Button
						aria-label={`Toggle selection for ${data.name}`}
						className={twMerge('absolute inset-0 z-10', !isSelectionActive && 'pointer-events-none hidden')}
						onPress={() => select(!isSelected)}
						variant="unset"
						static
					/>
					<CardSelectionCheckbox
						aria-label={`Select ${data.name}`}
						isSelectionActive={isSelectionActive}
						isSelected={isSelected}
						onChange={select}
						value={data.uuid}
					/>
					{props.kind === 'folders' ? (
						props.data.isOwner && <FolderEditDialog data={props.data} />
					) : (
						<TagEditDialog uuid={data.uuid} />
					)}
					<div className="min-w-0 grow">
						{cover && (isImage || isVideo) && metadata?.thumbnailWidth && metadata.thumbnailHeight ? (
							<>
								<FileThumbnailImage
									alt={cover.identifier}
									className="h-auto min-h-56 w-full object-cover"
									height={metadata.thumbnailHeight}
									src={thumbnailURL(cover)}
									width={metadata.thumbnailWidth}
								/>
								{canPreviewVideo && (isHovered || isFocusVisible) && (
									<FileThumbnailVideo
										key={cover.uuid}
										src={thumbnailURL(cover, 'webm')}
										className="object-cover"
									/>
								)}
							</>
						) : (
							<div className="flex aspect-square min-h-56 w-full flex-col items-center justify-center pb-40">
								<File aria-hidden size={32} />
								{cover && <span className="sr-only">{cover.filename}</span>}
							</div>
						)}
					</div>
					{isNSFW && (
						<div className="pointer-events-none absolute inset-0 flex place-content-center place-items-center bg-white/25 backdrop-blur-lg dark:bg-[#121212]/45">
							<EyeOff aria-hidden size={44} />
						</div>
					)}
				</div>
			</SelectableCard>
		</CollectionDropzone>
	);
}
