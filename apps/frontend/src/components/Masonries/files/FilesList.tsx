'use client';

import { FileOwnership } from '@/components/Masonries/files/FileOwnership';
import { FileThumbnail } from '@/components/Masonries/files/FileThumbnail';
import { FileThumbnailImage } from '@/components/Masonries/files/FileThumbnailImage';
import { MarqueeSelection } from '@/components/library/MarqueeSelection';
import { Button } from '@/components/ui/Button';
import { SelectionCheckbox } from '@/components/ui/SelectionCheckbox';
import {
	Table,
	TableBody,
	TableCell,
	TableColumn,
	TableHeader,
	TableRow,
	type TableRowProps
} from '@/components/ui/Table';
import { useFileMarqueeSelection, useFileSelectionPreview } from '@/hooks/useFileMarqueeSelection';
import { useViewer } from '@/hooks/useViewer';
import { type FileWithFileMetadata, fileMasonryModalItemAtom, fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { formatBytes } from '@/utils/file';
import { getSelectableFileIds } from '@/utils/fileSelection';
import { getFileDisplayName } from '@/utils/filesBrowser';
import { thumbnailURL } from '@/utils/publicMedia';
import { type SelectionBounds, intersectsSelectionBounds } from '@/utils/selectionBounds';
import { type Atom, useAtom, useSetAtom } from 'jotai';
import { File, ShieldAlert } from 'lucide-react';
import { type ComponentProps, use, useState } from 'react';
import { type Selection, TableStateContext } from 'react-aria-components';

function FileListSelectionCheckbox({ fileId }: { readonly fileId: string }) {
	const manager = use(TableStateContext)?.selectionManager;
	return <SelectionCheckbox slot="selection" onExtendSelection={() => manager?.extendSelection(fileId)} />;
}

function FileListRow({
	fileId,
	selectable,
	preview,
	...props
}: TableRowProps<FileWithFileMetadata> & {
	readonly fileId: string;
	readonly selectable: boolean;
	readonly preview: Atom<ReadonlySet<string>>;
}) {
	const isPreviewed = useFileSelectionPreview(preview, fileId);
	return (
		<TableRow
			{...props}
			id={fileId}
			className="group/file-row data-[selection-preview]:bg-accent/15 forced-colors:data-[selection-preview]:outline forced-colors:data-[selection-preview]:outline-[Highlight]"
			data-marquee-item={fileId}
			data-touch-file={selectable ? fileId : undefined}
			data-selection-preview={isPreviewed || undefined}
			selectionCheckbox={<FileListSelectionCheckbox fileId={fileId} />}
		/>
	);
}

function FileListPreviewButton({
	fileId,
	onPress,
	...props
}: ComponentProps<typeof Button> & { readonly fileId: string }) {
	const manager = use(TableStateContext)?.selectionManager;
	return (
		<Button
			{...props}
			data-touch-file-trigger
			onPress={event => {
				if (event.shiftKey && manager?.canSelectItem(fileId)) manager.extendSelection(fileId);
				else onPress?.(event);
			}}
		/>
	);
}

export function FilesList({
	files,
	showOwnership = false,
	allowQuarantineInformation = false
}: {
	readonly allowQuarantineInformation?: boolean;
	readonly files: FileWithFileMetadata[];
	readonly showOwnership?: boolean;
}) {
	const user = useViewer();
	const canManageFiles = Boolean(user?.permissions.canManageFiles);
	const selectableIds = getSelectableFileIds(files, canManageFiles);
	const selectable = new Set(selectableIds);
	const [selection, setSelection] = useAtom(fileMasonrySelectionAtom);
	const [tableSelection, setTableSelection] = useState<{ keys: Exclude<Selection, 'all'>; files: string[] }>();
	const setModalItem = useSetAtom(fileMasonryModalItemAtom);
	const { preview, ...marqueeActions } = useFileMarqueeSelection(selectable);

	function getHitKeys(bounds: SelectionBounds, surface: DOMRect, items: HTMLDivElement) {
		const viewportBounds = {
			left: bounds.left + surface.left,
			top: bounds.top + surface.top,
			right: bounds.right + surface.left,
			bottom: bounds.bottom + surface.top
		};
		const keys: string[] = [];
		for (const row of items.querySelectorAll<HTMLTableRowElement>('tr[data-marquee-item]')) {
			const key = row.dataset.marqueeItem;
			if (key && intersectsSelectionBounds(viewportBounds, row.getBoundingClientRect())) {
				keys.push(key);
			}
		}
		return keys;
	}

	function onSelectionChange(keys: Selection) {
		const next = keys === 'all' ? selectableIds : selectableIds.filter(id => keys.has(id));
		// Passing React Aria's keys back preserves its anchor and range endpoint across renders.
		setTableSelection(keys === 'all' ? undefined : { keys, files: next });
		setSelection(next);
	}

	function previewFile(file: FileWithFileMetadata) {
		setModalItem({ data: file, index: files.findIndex(item => item.uuid === file.uuid) });
	}

	return (
		<MarqueeSelection {...marqueeActions} enabled={selectable.size > 0} getHitKeys={getHitKeys}>
			<Table
				aria-label="Uploaded files"
				className="table-fixed"
				selectionMode={selectable.size ? 'multiple' : 'none'}
				disabledBehavior="selection"
				disabledKeys={files.filter(file => !selectable.has(file.uuid)).map(file => file.uuid)}
				selectionBehavior="toggle"
				selectedKeys={tableSelection?.files === selection ? tableSelection.keys : selection}
				onSelectionChange={onSelectionChange}
			>
				<TableHeader>
					<TableColumn isRowHeader>Name</TableColumn>
					<TableColumn className="w-28 hidden sm:table-cell">Size</TableColumn>
					<TableColumn className="w-40 hidden md:table-cell">Uploaded</TableColumn>
				</TableHeader>
				<TableBody items={files}>
					{file => (
						<FileListRow
							fileId={file.uuid}
							selectable={selectable.has(file.uuid)}
							preview={preview}
							textValue={getFileDisplayName(file)}
						>
							<TableCell className="min-w-0 px-2 sm:px-4">
								<div className="flex min-w-0 items-center gap-3">
									<div className="relative shrink-0">
										<FileListPreviewButton
											fileId={file.uuid}
											variant="unset"
											aria-label={`Preview thumbnail for ${getFileDisplayName(file)}`}
											isDisabled={Boolean(file.quarantineFile) && !allowQuarantineInformation}
											className="absolute inset-0 z-10 rounded-lg"
											onPress={() => previewFile(file)}
										/>
										<FileThumbnail file={file} className="size-11 shrink-0 rounded-lg bg-input">
											<span className="flex size-full items-center justify-center">
												{file.quarantineFile ? (
													<ShieldAlert aria-hidden className="size-5 text-amber-500" />
												) : file.fileMetadata?.thumbnailWidth &&
													file.fileMetadata.thumbnailHeight ? (
													<FileThumbnailImage
														src={thumbnailURL(file)}
														alt=""
														width={44}
														height={44}
														className="size-full object-cover"
													/>
												) : (
													<File aria-hidden className="size-5 text-default" />
												)}
											</span>
										</FileThumbnail>
									</div>
									<FileListPreviewButton
										fileId={file.uuid}
										isDisabled={Boolean(file.quarantineFile) && !allowQuarantineInformation}
										variant="discreet"
										className="h-auto w-full min-w-0 justify-start gap-3 px-0 text-left font-normal"
										onPress={() => previewFile(file)}
										aria-label={`${file.quarantineFile ? 'File information for' : 'Preview'} ${getFileDisplayName(file)}`}
									>
										<span className="min-w-0">
											<span className="block truncate text-sm text-highlight">
												{getFileDisplayName(file)}
											</span>
											<span className="block truncate text-xs text-default">
												{file.quarantineFile ? 'Quarantined' : file.filename}
											</span>
											{showOwnership && <FileOwnership isOwner={file.isOwner} />}
										</span>
									</FileListPreviewButton>
								</div>
							</TableCell>
							<TableCell className="hidden sm:table-cell text-default text-sm tabular-nums">
								{file.fileMetadata ? formatBytes(file.fileMetadata.size) : '—'}
							</TableCell>
							<TableCell className="hidden md:table-cell text-default text-sm tabular-nums">
								<time dateTime={file.createdAt}>{file.createdAt.slice(0, 10)}</time>
							</TableCell>
						</FileListRow>
					)}
				</TableBody>
			</Table>
		</MarqueeSelection>
	);
}
