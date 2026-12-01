'use client';

import { FileCardDetails } from '@/components/Masonries/files/FileCardDetails';
import { FileOwnership } from '@/components/Masonries/files/FileOwnership';
import { FileQuarantineNotice } from '@/components/Masonries/files/FileQuarantineNotice';
import { FileThumbnail } from '@/components/Masonries/files/FileThumbnail';
import { FileThumbnailImage } from '@/components/Masonries/files/FileThumbnailImage';
import { FileThumbnailVideo } from '@/components/Masonries/files/FileThumbnailVideo';
import { FilesList } from '@/components/Masonries/files/FilesList';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { CardSelectionCheckbox, SelectableCard } from '@/components/library/SelectableCard';
import { useMaxColumns } from '@/hooks/useMaxColumns';
import { useViewer } from '@/hooks/useViewer';
import {
	type FileWithFileMetadata,
	createFileMasonryItemSelectionAtom,
	fileMasonryMobileSelectionActiveAtom,
	fileMasonryModalItemAtom,
	fileMasonryModalItemIndexAtom,
	fileMasonryModalItemsAtom,
	fileMasonrySelectionActiveAtom,
	fileMasonrySelectionAtom
} from '@/store/filesMasonry';
import { showFileDetailsAtom } from '@/store/userSettings';
import { twMerge } from '@/styles/cva';
import { canSelectFile } from '@/utils/fileSelection';
import { type FileView, getFileDisplayName } from '@/utils/filesBrowser';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { AudioLines, File, Play, ShieldAlert } from 'lucide-react';
import type { RenderComponentProps } from 'masonic';

import { memo, useCallback, useEffect, useMemo } from 'react';
import { useFocusRing, useHover } from 'react-aria';
import { Button } from '../../ui/Button';
import { Masonry } from '../../ui/Masonry';

function FilesMasonryItem({
	item,
	showDetails,
	isAdmin,
	showOwnership,
	allowQuarantineInformation,
	canManageFiles
}: {
	readonly canManageFiles: boolean;
	readonly allowQuarantineInformation: boolean;
	readonly showDetails: boolean;
	readonly showOwnership: boolean;
	readonly isAdmin: boolean;
	readonly item: {
		readonly data: FileWithFileMetadata;
		readonly index: number;
	};
}) {
	const setModalItem = useSetAtom(fileMasonryModalItemAtom);
	const setSelection = useSetAtom(fileMasonrySelectionAtom);
	const selectionAtom = useMemo(() => createFileMasonryItemSelectionAtom(item.data.uuid), [item.data.uuid]);
	const isSelected = useAtomValue(selectionAtom);
	const selectionActive = useAtomValue(fileMasonrySelectionActiveAtom);
	const selectable = canSelectFile(item.data, canManageFiles);
	const isSelectionActive = selectionActive && selectable;

	const quarantined = Boolean(item.data.quarantineFile);
	const displayDetails = showDetails || quarantined;
	const isImage = item.data.fileMetadata?.mimeType?.startsWith('image/');
	const isVideo = item.data.fileMetadata?.mimeType?.startsWith('video/');
	const isAudio = item.data.fileMetadata?.mimeType?.startsWith('audio/');
	const hasThumbnail =
		!quarantined && item.data.fileMetadata?.thumbnailWidth && item.data.fileMetadata?.thumbnailHeight;
	const displayName = getFileDisplayName(item.data);
	const { hoverProps, isHovered } = useHover({ isDisabled: !isVideo || !hasThumbnail || isSelectionActive });
	const { focusProps, isFocusVisible } = useFocusRing({ within: true });
	const previewVideo = isVideo && hasThumbnail && !isSelectionActive && (isHovered || isFocusVisible);

	return (
		<SelectableCard
			isSelected={isSelected}
			className={displayDetails ? 'overflow-hidden rounded-lg bg-card shadow-base-sm' : undefined}
		>
			<div
				{...hoverProps}
				{...focusProps}
				className="group relative flex w-full outline-0 after:pointer-events-none after:absolute after:-inset-0 after:bg-gradient-to-t after:from-neutral-500/45 after:via-neutral-500/10 after:via-30% after:content-[''] dark:after:from-neutral-900/65 dark:after:via-neutral-900/10"
			>
				{!displayDetails && (
					<span
						aria-hidden="true"
						className="pointer-events-none absolute inset-0 z-[1] bg-white/4 opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none"
					/>
				)}
				{quarantined && !allowQuarantineInformation ? (
					<FileQuarantineNotice
						file={item.data}
						className={twMerge(
							'absolute inset-0 z-10',
							isSelectionActive ? 'pointer-events-none hidden' : ''
						)}
					/>
				) : (
					<a
						aria-label={`${quarantined ? 'File information for' : 'Preview'} ${displayName}${isVideo ? ' (video)' : ''}`}
						title={isVideo && hasThumbnail ? 'Video · Hover to preview' : undefined}
						className={twMerge(
							'absolute inset-0 z-10',
							isSelectionActive ? 'pointer-events-none hidden' : ''
						)}
						href={quarantined ? undefined : `${import.meta.env.VITE_BASE_API_URL}/${item.data.filename}`}
						role={quarantined ? 'button' : undefined}
						tabIndex={quarantined ? 0 : undefined}
						onKeyDown={event => {
							if (quarantined && (event.key === 'Enter' || event.key === ' ')) {
								event.preventDefault();
								setModalItem(item);
							}
						}}
						onClick={event => {
							event.preventDefault();
							setModalItem(item);
						}}
						rel="noopener noreferrer"
						target="_blank"
					>
						<span className="sr-only">
							{quarantined ? 'File information' : 'Preview'} {displayName}
						</span>
					</a>
				)}
				{selectable && (
					<>
						<Button
							aria-label={`Toggle selection for ${displayName}`}
							className={twMerge(
								'absolute inset-0 z-10 hidden',
								isSelectionActive ? 'block' : 'pointer-events-none'
							)}
							onPress={() =>
								setSelection(draft => {
									if (draft.includes(item.data.uuid)) {
										draft.splice(draft.indexOf(item.data.uuid), 1);
									} else {
										draft.push(item.data.uuid);
									}
								})
							}
							variant="unset"
						/>
						<CardSelectionCheckbox
							aria-label={`Select ${displayName}`}
							isSelectionActive={isSelectionActive}
							isSelected={isSelected}
							onChange={isSelected => {
								setSelection(draft => {
									if (isSelected) {
										draft.push(item.data.uuid);
									} else {
										draft.splice(draft.indexOf(item.data.uuid), 1);
									}
								});
							}}
							value={item.data.uuid}
						/>
					</>
				)}
				{!quarantined && isVideo && (
					<span
						aria-hidden="true"
						className="pointer-events-none absolute bottom-2 right-2 z-10 flex size-6 items-center justify-center rounded-md bg-card text-highlight shadow-base-sm ring-1 ring-white/10"
					>
						<Play className="ml-0.5" size={12} fill="currentColor" />
					</span>
				)}
				<FileThumbnail file={item.data} className="min-w-0 grow" revealPosition="top-right">
					{quarantined ? (
						<span className="flex h-32 flex-col items-center justify-center gap-2 bg-input text-amber-500">
							<ShieldAlert aria-hidden size={24} />
							<span className="text-xs">Quarantined</span>
						</span>
					) : (isImage || isVideo) && hasThumbnail ? (
						<>
							{previewVideo ? (
								<FileThumbnailVideo
									src={`${import.meta.env.VITE_BASE_API_URL}/thumbnails/${item.data.identifier}.webm?v=${encodeURIComponent(item.data.thumbnailVersion ?? '')}`}
								/>
							) : null}
							<FileThumbnailImage
								alt={item.data.identifier}
								className="h-auto w-full outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
								height={item.data.fileMetadata!.thumbnailHeight!}
								src={`${import.meta.env.VITE_BASE_API_URL}/thumbnails/${item.data.identifier}.webp?v=${encodeURIComponent(item.data.thumbnailVersion ?? '')}`}
								width={item.data.fileMetadata!.thumbnailWidth!}
							/>
						</>
					) : (
						<span className="flex min-h-32 flex-col place-content-center place-items-center gap-4 px-3 py-4">
							{isAudio ? <AudioLines aria-hidden size={44} /> : <File aria-hidden size={44} />}
							{!displayDetails && (
								<span className="line-clamp-3 w-full text-center wrap-anywhere" title={displayName}>
									{displayName}
								</span>
							)}
						</span>
					)}
				</FileThumbnail>
			</div>
			{displayDetails && <FileCardDetails file={item.data} isAdmin={isAdmin} />}
			{showOwnership && item.data.isOwner === false && (
				<div className="px-2 py-1">
					<FileOwnership isOwner={item.data.isOwner} />
				</div>
			)}
		</SelectableCard>
	);
}

export type FilesResponse = { count: number; results: FileWithFileMetadata[] };
export const FilesMasonry = memo(function FilesMasonry({
	data,
	view = 'masonry',
	isAdmin = false,
	showOwnership = false,
	allowQuarantineInformation = false
}: {
	readonly data: FilesResponse | undefined;
	readonly allowQuarantineInformation?: boolean;
	readonly view?: FileView;
	readonly isAdmin?: boolean;
	readonly showOwnership?: boolean;
}) {
	const maxColumns = useMaxColumns();
	const user = useViewer();
	const canManageFiles = Boolean(user?.permissions.canManageFiles);
	const showDetails = useAtomValue(showFileDetailsAtom);
	const setModalItem = useSetAtom(fileMasonryModalItemAtom);
	const setModalItems = useSetAtom(fileMasonryModalItemsAtom);
	const [modalItemIndex, setModalItemIndex] = useAtom(fileMasonryModalItemIndexAtom);
	const setSelection = useSetAtom(fileMasonrySelectionAtom);
	const setIsMobileSelectionActive = useSetAtom(fileMasonryMobileSelectionActiveAtom);

	// Masonic uses this as a component type, so a new function remounts every card.
	const renderItem = useCallback(
		(item: RenderComponentProps<FileWithFileMetadata>) => (
			<FilesMasonryItem
				canManageFiles={canManageFiles}
				allowQuarantineInformation={allowQuarantineInformation}
				item={item}
				showDetails={showDetails}
				isAdmin={isAdmin}
				showOwnership={showOwnership}
			/>
		),
		[showDetails, isAdmin, showOwnership, allowQuarantineInformation, canManageFiles]
	);

	useEffect(() => {
		setModalItems(data?.results ?? null);
		setModalItem(current => {
			if (!current) return null;
			const index = data?.results.findIndex(file => file.uuid === current.data.uuid) ?? -1;
			const file = data?.results[index];
			return file && (!file.quarantineFile || allowQuarantineInformation) ? { data: file, index } : null;
		});
		setModalItemIndex(0);
		setSelection(selection =>
			selection.filter(uuid =>
				data?.results.some(file => file.uuid === uuid && canSelectFile(file, canManageFiles))
			)
		);
	}, [
		data,
		allowQuarantineInformation,
		canManageFiles,
		setModalItem,
		setModalItemIndex,
		setModalItems,
		setSelection
	]);

	useEffect(
		() => () => {
			setModalItemIndex(0);
			setModalItems(null);
			setModalItem(null);
			setSelection([]);
			setIsMobileSelectionActive(false);
		},
		[setIsMobileSelectionActive, setModalItem, setModalItemIndex, setModalItems, setSelection]
	);

	if (!data?.results.length) {
		return 'No uploads found.';
	}

	if (view === 'list')
		return (
			<FilesList
				allowQuarantineInformation={allowQuarantineInformation}
				files={data.results}
				showOwnership={showOwnership}
			/>
		);

	return (
		<Masonry
			fallback={<LibrarySkeleton kind="files" />}
			columnGutter={8}
			columnWidth={150}
			itemKey={item => item.identifier}
			items={data.results}
			key={data.results.map(file => file.uuid).join(',')}
			maxColumnCount={maxColumns}
			render={renderItem}
			role="list"
			scrollToIndex={{ index: modalItemIndex, align: 'center' }}
		/>
	);
});
