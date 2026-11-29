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
import { Link } from '@tanstack/react-router';
import { useAtom, useAtomValue } from 'jotai';
import { EyeOff, File } from 'lucide-react';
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
	const isImage = data.coverImage?.fileMetadata?.mimeType?.startsWith('image/');
	const isVideo = data.coverImage?.fileMetadata?.mimeType?.startsWith('video/');
	const canPreviewVideo = kind === 'tags' && isVideo;
	const hasThumbnail =
		data.coverImage?.fileMetadata?.thumbnailWidth && data.coverImage?.fileMetadata?.thumbnailHeight;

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
				<div className="group relative flex w-full overflow-hidden outline-0 after:pointer-events-none after:absolute after:inset-0 after:bg-gradient-to-t after:from-neutral-500/80 after:via-neutral-500/40 after:via-30% after:content-[''] dark:after:from-neutral-900/80 dark:after:via-neutral-900/40">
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
						{(isImage || isVideo) && hasThumbnail ? (
							<>
								{canPreviewVideo ? (
									<video
										autoPlay
										className="hidden h-auto min-h-56 w-full object-cover group-hover:block"
										height={data.coverImage!.fileMetadata!.thumbnailHeight!}
										key={data.coverImage!.identifier}
										loop
										muted
										width={data.coverImage!.fileMetadata!.thumbnailWidth!}
									>
										<source
											src={`${import.meta.env.VITE_BASE_API_URL}/thumbnails/${data.coverImage!.identifier}.webm`}
											type="video/webm"
										/>
									</video>
								) : null}
								<img
									alt={data.coverImage!.identifier}
									className={twMerge(
										'h-auto min-h-56 w-full object-cover',
										canPreviewVideo ? 'group-hover:hidden' : ''
									)}
									height={data.coverImage!.fileMetadata!.thumbnailHeight!}
									src={`${import.meta.env.VITE_BASE_API_URL}/thumbnails/${data.coverImage!.identifier}.webp`}
									width={data.coverImage!.fileMetadata!.thumbnailWidth!}
								/>
							</>
						) : (
							<div className="flex aspect-square min-h-56 w-full flex-col items-center justify-center pb-40">
								<File aria-hidden size={32} />
								{data.coverImage && <span className="sr-only">{data.coverImage.filename}</span>}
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
