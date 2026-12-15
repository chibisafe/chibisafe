'use client';

import { FileCardDetails } from '@/components/Masonries/files/FileCardDetails';
import { FileOwnership } from '@/components/Masonries/files/FileOwnership';
import { FileQuarantineNotice } from '@/components/Masonries/files/FileQuarantineNotice';
import { FileThumbnail } from '@/components/Masonries/files/FileThumbnail';
import { FileThumbnailGif } from '@/components/Masonries/files/FileThumbnailGif';
import { FileThumbnailImage } from '@/components/Masonries/files/FileThumbnailImage';
import { FileThumbnailVideo } from '@/components/Masonries/files/FileThumbnailVideo';
import { FilesList } from '@/components/Masonries/files/FilesList';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { MarqueeSelection } from '@/components/library/MarqueeSelection';
import { CardSelectionCheckbox, SelectableCard } from '@/components/library/SelectableCard';
import { useFileMarqueeSelection, useFileSelectionPreview } from '@/hooks/useFileMarqueeSelection';
import { useMaxColumns } from '@/hooks/useMaxColumns';
import { useViewer } from '@/hooks/useViewer';
import { type FileRangeSelection, createFileRangeSelection } from '@/store/fileRangeSelection';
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
import { getSelectableFileIds } from '@/utils/fileSelection';
import { type FileView, getFileDisplayName } from '@/utils/filesBrowser';
import { thumbnailURL } from '@/utils/publicMedia';
import { type SelectionBounds, intersectsSelectionBounds } from '@/utils/selectionBounds';
import { type Atom, atom, useAtom, useAtomValue, useSetAtom } from 'jotai';
import { AudioLines, File, Play, ShieldAlert } from 'lucide-react';
import type { RenderComponentProps } from 'masonic';

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useFocusRing, useHover } from 'react-aria';
import { Button } from '../../ui/Button';
import { Masonry, type MasonryLayout } from '../../ui/Masonry';

function FilesMasonryItem({
	item,
	showDetails,
	isAdmin,
	showOwnership,
	allowQuarantineInformation,
	selectable,
	range,
	preview
}: {
	readonly selectable: boolean;
	readonly range: FileRangeSelection;
	readonly preview: Atom<ReadonlySet<string>>;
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
	const uuid = item.data.uuid;
	const select = useSetAtom(range.selectAtom);
	const selectionAtom = useMemo(() => createFileMasonryItemSelectionAtom(uuid), [uuid]);
	const anchorAtom = useMemo(() => atom(get => get(range.anchorAtom) === uuid), [range, uuid]);
	const isSelected = useAtomValue(selectionAtom);
	const isSelectionPreview = useFileSelectionPreview(preview, uuid);
	const isRangeStart = useAtomValue(anchorAtom);
	const selectionActive = useAtomValue(fileMasonrySelectionActiveAtom);
	const isSelectionActive = selectionActive && selectable;
	const rangeStartId = useId();

	const quarantined = Boolean(item.data.quarantineFile);
	const displayDetails = showDetails || quarantined;
	const mimeType = item.data.fileMetadata?.mimeType;
	const isImage = mimeType?.startsWith('image/');
	const isGif = mimeType === 'image/gif';
	const isVideo = mimeType?.startsWith('video/');
	const isAudio = mimeType?.startsWith('audio/');
	const previewType = isGif ? 'GIF' : isVideo ? 'video' : undefined;
	const hasThumbnail =
		!quarantined && item.data.fileMetadata?.thumbnailWidth && item.data.fileMetadata?.thumbnailHeight;
	const displayName = getFileDisplayName(item.data);
	const fileUrl = `${import.meta.env.VITE_BASE_API_URL}/${item.data.filename}`;
	const canPreview = Boolean(previewType && hasThumbnail && !isSelectionActive);
	const { hoverProps, isHovered } = useHover({ isDisabled: !canPreview });
	const { focusProps, isFocusVisible } = useFocusRing({ within: true });
	const showPreview = canPreview && (isHovered || isFocusVisible);

	return (
		<SelectableCard
			isSelected={isSelected}
			isSelectionPreview={isSelectionPreview}
			marqueeItem
			touchFile={selectable ? uuid : undefined}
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
						data-touch-file-trigger
						aria-label={`${quarantined ? 'File information for' : 'Preview'} ${displayName}${previewType ? ` (${previewType})` : ''}`}
						title={canPreview ? `${isVideo ? 'Video' : previewType} · Hover to preview` : undefined}
						className={twMerge(
							'absolute inset-0 z-10',
							isSelectionActive ? 'pointer-events-none hidden' : ''
						)}
						href={quarantined ? undefined : fileUrl}
						role={quarantined ? 'button' : undefined}
						tabIndex={quarantined ? 0 : undefined}
						onKeyDown={event => {
							if (quarantined && (event.key === 'Enter' || event.key === ' ')) {
								event.preventDefault();
								if (selectable && event.shiftKey) select(uuid, true);
								else setModalItem(item);
							}
						}}
						onClick={event => {
							event.preventDefault();
							if (selectable && event.shiftKey) select(uuid, true);
							else setModalItem(item);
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
							data-touch-file-trigger
							aria-describedby={isRangeStart ? rangeStartId : undefined}
							className={twMerge(
								'absolute inset-0 z-10 hidden',
								isSelectionActive ? 'block' : 'pointer-events-none'
							)}
							onPress={event => select(uuid, event.shiftKey)}
							variant="unset"
						/>
						<CardSelectionCheckbox
							aria-label={`Select ${displayName}`}
							aria-describedby={isRangeStart ? rangeStartId : undefined}
							isSelectionActive={isSelectionActive}
							isSelected={isSelected}
							onChange={() => select(uuid)}
							onExtendSelection={() => select(uuid, true)}
							value={uuid}
						/>
					</>
				)}
				{isRangeStart && (
					<span
						id={rangeStartId}
						className="pointer-events-none absolute bottom-2 left-2 z-20 rounded-sm bg-card px-1.5 py-0.5 text-xs text-accent shadow-base-sm"
					>
						Range start
					</span>
				)}
				{!quarantined && previewType && (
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
							{showPreview && isGif && <FileThumbnailGif key={fileUrl} src={fileUrl} />}
							{showPreview && isVideo && <FileThumbnailVideo src={thumbnailURL(item.data, 'webm')} />}
							<FileThumbnailImage
								alt={item.data.identifier}
								className="h-auto w-full outline outline-1 -outline-offset-1 outline-black/10 peer-data-[gif-loaded=true]:opacity-0 dark:outline-white/10"
								height={item.data.fileMetadata!.thumbnailHeight!}
								src={thumbnailURL(item.data)}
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

function FilesGrid({
	files,
	selectableIds,
	maxColumns,
	modalItemIndex,
	showDetails,
	isAdmin,
	showOwnership,
	allowQuarantineInformation
}: {
	readonly files: FileWithFileMetadata[];
	readonly selectableIds: readonly string[];
	readonly maxColumns: number;
	readonly modalItemIndex: number;
	readonly showDetails: boolean;
	readonly isAdmin: boolean;
	readonly showOwnership: boolean;
	readonly allowQuarantineInformation: boolean;
}) {
	// The grid is keyed by file order and eligibility. Metadata refreshes keep its selection and card components.
	const [{ selectable, range }] = useState(() => ({
		selectable: new Set(selectableIds),
		range: createFileRangeSelection(selectableIds)
	}));
	const layout = useRef<MasonryLayout>(null);
	const { preview, ...marqueeActions } = useFileMarqueeSelection(selectable);

	function getHitKeys(bounds: SelectionBounds, surface: DOMRect) {
		const masonry = layout.current;
		const grid = masonry?.container.current;
		if (!masonry || !grid) return [];
		const gridBounds = grid.getBoundingClientRect();
		const offsetX = gridBounds.left - surface.left;
		const offsetY = gridBounds.top - surface.top;
		const { columnWidth } = masonry.positioner;
		return masonry.positioner.all().flatMap((position, index) => {
			const key = files[index]?.uuid;
			if (!key) return [];
			const left = position.left + offsetX;
			const top = position.top + offsetY;
			return intersectsSelectionBounds(bounds, {
				left,
				top,
				right: left + columnWidth,
				bottom: top + position.height
			})
				? [key]
				: [];
		});
	}

	// Masonic uses this as a component type, so a new function remounts every card.
	const renderItem = useCallback(
		(item: RenderComponentProps<FileWithFileMetadata>) => (
			<FilesMasonryItem
				selectable={selectable.has(item.data.uuid)}
				range={range}
				preview={preview}
				allowQuarantineInformation={allowQuarantineInformation}
				item={item}
				showDetails={showDetails}
				isAdmin={isAdmin}
				showOwnership={showOwnership}
			/>
		),
		[allowQuarantineInformation, isAdmin, preview, range, selectable, showDetails, showOwnership]
	);

	return (
		<MarqueeSelection {...marqueeActions} enabled={selectable.size > 0} getHitKeys={getHitKeys}>
			<Masonry
				fallback={<LibrarySkeleton kind="files" />}
				columnGutter={8}
				columnWidth={150}
				itemKey={item => item.identifier}
				items={files}
				layoutRef={layout}
				maxColumnCount={maxColumns}
				render={renderItem}
				role="list"
				scrollToIndex={{ index: modalItemIndex, align: 'center' }}
			/>
		</MarqueeSelection>
	);
}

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

	useEffect(() => {
		setModalItems(data?.results ?? null);
		setModalItem(current => {
			if (!current) return null;
			const index = data?.results.findIndex(file => file.uuid === current.data.uuid) ?? -1;
			const file = data?.results[index];
			return file && (!file.quarantineFile || allowQuarantineInformation) ? { data: file, index } : null;
		});
		setModalItemIndex(0);
		const selectable = new Set(getSelectableFileIds(data?.results ?? [], canManageFiles));
		setSelection(selection => {
			const next = selection.filter(uuid => selectable.has(uuid));
			return next.length === selection.length ? selection : next;
		});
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

	const fileIds = data.results.map(file => file.uuid);
	// React Aria rows cannot change IDs when a cached page replaces the current list.
	if (view === 'list')
		return (
			<FilesList
				key={JSON.stringify(fileIds)}
				allowQuarantineInformation={allowQuarantineInformation}
				files={data.results}
				showOwnership={showOwnership}
			/>
		);

	const selectableIds = getSelectableFileIds(data.results, canManageFiles);
	return (
		<FilesGrid
			key={JSON.stringify([fileIds, selectableIds])}
			files={data.results}
			selectableIds={selectableIds}
			maxColumns={maxColumns}
			modalItemIndex={modalItemIndex}
			showDetails={showDetails}
			showOwnership={showOwnership}
			allowQuarantineInformation={allowQuarantineInformation}
			isAdmin={isAdmin}
		/>
	);
});
