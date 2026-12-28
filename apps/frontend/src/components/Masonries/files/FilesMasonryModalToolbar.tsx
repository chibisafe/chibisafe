'use client';

import { useViewer } from '@/hooks/useViewer';

import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { DeleteFileDialog } from '@/components/dialogs/files/DeleteFileDialog';
import { LibraryError } from '@/components/library/LibraryError';
import { Button } from '@/components/ui/Button';
import { Link } from '@/components/ui/Link';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/Menu';
import { ModalBody, ModalContent, ModalHeader } from '@/components/ui/Modal';
import { PopoverClose, PopoverContent, PopoverDescription } from '@/components/ui/Popover';
import { TextField } from '@/components/ui/TextField';
import { Tooltip, TooltipContent } from '@/components/ui/Tooltip';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { type FileWithFileMetadata, closeFilePreviewAtom, fileMasonryModalItemAtom } from '@/store/filesMasonry';
import { openDialogAtom } from '@/store/openDialog';
import { buttonStyles } from '@/styles/ui/button';
import { copyText } from '@/utils/clipboard';
import { canDownloadFile, fileDownloadUrl } from '@/utils/filesBrowser';
import { uploadFileUrl } from '@/utils/uploadResult';
import { useAtom, useSetAtom } from 'jotai';
import {
	Download,
	Ellipsis,
	ExternalLink,
	Info,
	LinkIcon,
	QrCode,
	RefreshCw,
	ShieldAlert,
	Trash2,
	X
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { DialogTrigger } from 'react-aria-components';
import { toast } from 'sonner';
import { useMediaQuery } from 'usehooks-ts';
import { FilesMasonryModalInformation } from './FilesMasonryModalInformation';

export function FilesMasonryModalToolbar({
	data,
	isAdmin = false
}: { readonly data: FileWithFileMetadata; readonly isAdmin?: boolean }) {
	const mutation = useLibraryMutation();
	const user = useViewer();
	const isOwner = data.isOwner === true;
	const canEdit = !data.publicPreview && (isOwner || Boolean(user?.permissions.canManageFiles));
	const canModerate = !data.publicPreview && isAdmin && user?.permissions.canManageFiles;
	const canDownload = canDownloadFile(data, user?.permissions.canManageFiles);
	const canShare = !data.quarantineFile;
	const closePreview = useSetAtom(closeFilePreviewAtom);
	const setModalItem = useSetAtom(fileMasonryModalItemAtom);
	const [openDialog, setOpenDialog] = useAtom(openDialogAtom);
	const [reason, setReason] = useState('');
	const isDesktop = useMediaQuery('(min-width: 640px)', { initializeWithValue: false });
	const fileUrl = uploadFileUrl(data.filename);
	const downloadUrl = fileDownloadUrl(data);
	const openFileUrl = `${import.meta.env.VITE_BASE_API_URL}/${data.filename}`;
	const moderationLabel = canShare ? 'Quarantine file' : 'Restore file';
	const mimeType = data.fileMetadata?.mimeType;
	const supportsThumbnails = mimeType?.startsWith('image/') || mimeType?.startsWith('video/');
	const canRegenerate = canEdit && supportsThumbnails;
	const showInformation = () => setOpenDialog('file-information');
	const deleteFile = () => setOpenDialog('delete-file');
	const moderateFile = () => {
		setReason('');
		setOpenDialog('moderate-file');
	};
	const regenerateThumbnail = () =>
		void mutation.run({ operation: 'files', action: 'regenerate', uuids: [data.uuid] });
	const onQrOpenChange = (isOpen: boolean) => setOpenDialog(isOpen ? 'file-qr' : null);
	const copyFileLink = () => {
		void copyText(fileUrl).then(
			() => toast.success('Link copied.'),
			error => toast.error(error instanceof Error ? error.message : 'Could not copy link.')
		);
	};
	const qrCode = (
		<QRCodeSVG
			aria-hidden
			className="h-auto max-w-full shrink-0 forced-color-adjust-none"
			marginSize={4}
			size={220}
			value={fileUrl}
		/>
	);

	return (
		<div className="fixed inset-x-0 top-0 z-10 flex min-h-24 max-w-full flex-wrap place-content-center p-4 items-center gap-2 w-fit justify-self-center">
			{isDesktop && canDownload && (
				<Tooltip delay={250}>
					<Link
						aria-label="Download"
						download
						className={buttonStyles({ variant: 'unset', size: 'icon' })}
						href={downloadUrl}
						rel="noreferrer noopener external"
						variant="unset"
					>
						<Download aria-hidden size={22} />
					</Link>
					<TooltipContent>Download</TooltipContent>
				</Tooltip>
			)}
			{!data.publicPreview && (isDesktop || !canShare) && (
				<Tooltip delay={250}>
					<Button
						aria-label="Show file information"
						size="icon"
						variant="unset"
						className="max-sm:size-11"
						onPress={showInformation}
					>
						<Info aria-hidden size={22} />
					</Button>
					<TooltipContent>File information</TooltipContent>
				</Tooltip>
			)}
			{isDesktop && canShare && (
				<Tooltip delay={250}>
					<Link
						aria-label="Open in new tab"
						className={buttonStyles({ variant: 'unset', size: 'icon' })}
						href={openFileUrl}
						rel="noreferrer noopener external"
						target="_blank"
						variant="unset"
					>
						<ExternalLink aria-hidden size={22} />
					</Link>
					<TooltipContent>Open in new tab</TooltipContent>
				</Tooltip>
			)}
			{canShare && (
				<Tooltip delay={250}>
					<Button
						aria-label="Copy link"
						size="icon"
						variant="unset"
						className="max-sm:size-11"
						onPress={copyFileLink}
					>
						<LinkIcon aria-hidden size={22} />
					</Button>
					<TooltipContent>Copy link</TooltipContent>
				</Tooltip>
			)}
			{isDesktop && canShare && (
				<>
					<DialogTrigger key={data.uuid} isOpen={openDialog === 'file-qr'} onOpenChange={onQrOpenChange}>
						<Tooltip delay={250}>
							<Button aria-label="Show QR code" size="icon" variant="unset">
								<QrCode aria-hidden size={22} />
							</Button>
							<TooltipContent>Show QR code</TooltipContent>
						</Tooltip>
						<PopoverContent
							aria-label="Share by QR code"
							placement="bottom"
							offset={8}
							className="z-50 w-80 rounded-xl border-divider/30 bg-card text-highlight shadow-floating dark:border-divider/30 dark:bg-card"
							respectScreen={false}
							showArrow={false}
						>
							<div className="flex min-h-0 flex-col items-center gap-3 p-4 text-center">
								<div className="flex w-full flex-col items-center gap-3 overflow-y-auto">
									{qrCode}
									<PopoverDescription className="text-default">
										Scan to open this file
									</PopoverDescription>
								</div>
								<PopoverClose className="shrink-0" size="sm">
									Close
								</PopoverClose>
							</div>
						</PopoverContent>
					</DialogTrigger>
					{canRegenerate && (
						<Tooltip delay={250}>
							<Button
								aria-label="Regenerate thumbnail"
								size="icon"
								variant="unset"
								isDisabled={mutation.pending}
								onPress={regenerateThumbnail}
							>
								<RefreshCw aria-hidden size={22} />
							</Button>
							<TooltipContent>Regenerate thumbnail</TooltipContent>
						</Tooltip>
					)}
				</>
			)}
			{!data.publicPreview && isDesktop && (
				<Tooltip delay={250}>
					<Button
						aria-label="Delete file"
						isDisabled={!canEdit}
						size="icon"
						variant="unset"
						onPress={deleteFile}
					>
						<Trash2 aria-hidden size={22} />
					</Button>
					<TooltipContent>Delete file</TooltipContent>
				</Tooltip>
			)}
			{isDesktop && canModerate && (
				<Tooltip delay={250}>
					<Button aria-label={moderationLabel} size="icon" variant="unset" onPress={moderateFile}>
						<ShieldAlert aria-hidden size={22} />
					</Button>
					<TooltipContent>{moderationLabel}</TooltipContent>
				</Tooltip>
			)}
			{!isDesktop && (canShare || canEdit || canModerate) && (
				<Menu respectScreen={false}>
					<MenuTrigger aria-label="More file actions" size="icon" variant="unset" className="size-11">
						<Ellipsis aria-hidden size={22} />
					</MenuTrigger>
					<MenuContent aria-label="File actions" placement="bottom" offset={8}>
						{canShare && (
							<>
								{canDownload && (
									<MenuItem href={downloadUrl} download>
										Download
									</MenuItem>
								)}
								{!data.publicPreview && (
									<MenuItem onAction={showInformation}>File information</MenuItem>
								)}
								<MenuItem href={openFileUrl} target="_blank" rel="noreferrer noopener external">
									Open in new tab
								</MenuItem>
								<MenuItem onAction={() => onQrOpenChange(true)}>Show QR code</MenuItem>
								{canRegenerate && (
									<MenuItem isDisabled={mutation.pending} onAction={regenerateThumbnail}>
										Regenerate thumbnail
									</MenuItem>
								)}
							</>
						)}
						{canModerate && <MenuItem onAction={moderateFile}>{moderationLabel}</MenuItem>}
						{canEdit && (
							<MenuItem isDestructive onAction={deleteFile}>
								Delete file
							</MenuItem>
						)}
					</MenuContent>
				</Menu>
			)}
			{!isDesktop && canShare && (
				<ModalContent
					aria-label="Share by QR code"
					size="sm"
					isBlurred
					isOpen={openDialog === 'file-qr'}
					onOpenChange={onQrOpenChange}
				>
					<ModalHeader title="Share by QR code" description="Scan to open this file" />
					<ModalBody className="items-center pb-6">{qrCode}</ModalBody>
				</ModalContent>
			)}
			{canModerate && openDialog === 'moderate-file' && (
				<ManagementDialog
					title={data.quarantineFile ? 'Restore file?' : 'Quarantine file?'}
					description={
						data.quarantineFile
							? 'Make this file available again.'
							: 'Remove public access to this file while keeping it for review.'
					}
					pending={mutation.pending}
					error={mutation.error}
					onClose={() => setOpenDialog(null)}
					confirmText={data.quarantineFile ? 'Restore file' : 'Quarantine file'}
					onConfirm={() =>
						void mutation
							.run({
								operation: 'files',
								action: data.quarantineFile ? 'restore' : 'quarantine',
								uuids: [data.uuid],
								reason
							})
							.then(ok => {
								if (ok) {
									setOpenDialog(null);
									setModalItem(null);
								}
							})
					}
				>
					{!data.quarantineFile && (
						<TextField
							label="Reason (optional)"
							value={reason}
							onChange={setReason}
							isDisabled={mutation.pending}
						/>
					)}
				</ManagementDialog>
			)}

			<Button
				aria-label="Close preview"
				size="icon"
				variant="unset"
				className="max-sm:size-11"
				onPress={() => closePreview()}
			>
				<X aria-hidden size={22} />
			</Button>
			<LibraryError error={mutation.error} />
			{!data.publicPreview && (
				<>
					<DeleteFileDialog uuid={data.uuid} onDelete={() => setModalItem(null)} />
					<FilesMasonryModalInformation data={data} isAdmin={isAdmin} />
				</>
			)}
		</div>
	);
}
