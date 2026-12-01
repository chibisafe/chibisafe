'use client';

import { FileOwnership } from '@/components/Masonries/files/FileOwnership';
import { FileThumbnail } from '@/components/Masonries/files/FileThumbnail';
import { FileThumbnailImage } from '@/components/Masonries/files/FileThumbnailImage';
import { Button } from '@/components/ui/Button';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/Table';
import { useViewer } from '@/hooks/useViewer';
import { type FileWithFileMetadata, fileMasonryModalItemAtom, fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { formatBytes } from '@/utils/file';
import { canSelectFile } from '@/utils/fileSelection';
import { getFileDisplayName } from '@/utils/filesBrowser';
import { useAtom, useSetAtom } from 'jotai';
import { File, ShieldAlert } from 'lucide-react';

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
	const selectableFiles = files.filter(file => canSelectFile(file, canManageFiles));
	const [selection, setSelection] = useAtom(fileMasonrySelectionAtom);
	const setModalItem = useSetAtom(fileMasonryModalItemAtom);

	return (
		<Table
			aria-label="Uploaded files"
			className="table-fixed"
			selectionMode={selectableFiles.length ? 'multiple' : 'none'}
			disabledBehavior="selection"
			disabledKeys={files.filter(file => !canSelectFile(file, canManageFiles)).map(file => file.uuid)}
			selectionBehavior="toggle"
			selectedKeys={selection}
			onSelectionChange={keys =>
				setSelection(
					selectableFiles.filter(file => keys === 'all' || keys.has(file.uuid)).map(file => file.uuid)
				)
			}
		>
			<TableHeader>
				<TableColumn isRowHeader>Name</TableColumn>
				<TableColumn className="w-28 hidden sm:table-cell">Size</TableColumn>
				<TableColumn className="w-40 hidden md:table-cell">Uploaded</TableColumn>
			</TableHeader>
			<TableBody items={files}>
				{file => (
					<TableRow id={file.uuid} textValue={getFileDisplayName(file)} className="group/file-row">
						<TableCell className="min-w-0 px-2 sm:px-4">
							<div className="flex min-w-0 items-center gap-3">
								<div className="relative shrink-0">
									<Button
										variant="unset"
										aria-label={`Preview thumbnail for ${getFileDisplayName(file)}`}
										isDisabled={Boolean(file.quarantineFile) && !allowQuarantineInformation}
										className="absolute inset-0 z-10 rounded-lg"
										onPress={() =>
											setModalItem({
												data: file,
												index: files.findIndex(item => item.uuid === file.uuid)
											})
										}
									/>
									<FileThumbnail file={file} className="size-11 shrink-0 rounded-lg bg-input">
										<span className="flex size-full items-center justify-center">
											{file.quarantineFile ? (
												<ShieldAlert aria-hidden className="size-5 text-amber-500" />
											) : file.fileMetadata?.thumbnailWidth &&
												file.fileMetadata.thumbnailHeight ? (
												<FileThumbnailImage
													src={`${import.meta.env?.VITE_BASE_API_URL ?? ''}/thumbnails/${file.identifier}.webp?v=${encodeURIComponent(file.thumbnailVersion ?? '')}`}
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
								<Button
									isDisabled={Boolean(file.quarantineFile) && !allowQuarantineInformation}
									variant="discreet"
									className="h-auto w-full min-w-0 justify-start gap-3 px-0 text-left font-normal"
									onPress={() =>
										setModalItem({
											data: file,
											index: files.findIndex(item => item.uuid === file.uuid)
										})
									}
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
								</Button>
							</div>
						</TableCell>
						<TableCell className="hidden sm:table-cell text-default text-sm tabular-nums">
							{file.fileMetadata ? formatBytes(file.fileMetadata.size) : '—'}
						</TableCell>
						<TableCell className="hidden md:table-cell text-default text-sm tabular-nums">
							<time dateTime={file.createdAt}>{file.createdAt.slice(0, 10)}</time>
						</TableCell>
					</TableRow>
				)}
			</TableBody>
		</Table>
	);
}
