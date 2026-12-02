'use client';

import { useViewer } from '@/hooks/useViewer';

import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { DeleteFileDialog } from '@/components/dialogs/files/DeleteFileDialog';
import { LibraryError } from '@/components/library/LibraryError';
import { Button } from '@/components/ui/Button';
import { Link } from '@/components/ui/Link';
import { ModalBody, ModalContent, ModalFooter, ModalHeader } from '@/components/ui/Modal';
import { PopoverClose, PopoverContent, PopoverDescription } from '@/components/ui/Popover';
import { TextField } from '@/components/ui/TextField';
import { Tooltip, TooltipContent } from '@/components/ui/Tooltip';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { type FileWithFileMetadata, fileMasonryModalItemAtom } from '@/store/filesMasonry';
import { openDialogAtom } from '@/store/openDialog';
import { buttonStyles } from '@/styles/ui/button';
import { copyText } from '@/utils/clipboard';
import { uploadFileUrl } from '@/utils/uploadResult';
import { useAtom, useSetAtom } from 'jotai';
import { Download, ExternalLink, Info, LinkIcon, QrCode, RefreshCw, ShieldAlert, Trash2, X } from 'lucide-react';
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
	const canEdit = data.isOwner === true || Boolean(user?.permissions.canManageFiles);
	const setModalItem = useSetAtom(fileMasonryModalItemAtom);
	const [openDialog, setOpenDialog] = useAtom(openDialogAtom);
	const [reason, setReason] = useState('');
	const isDesktop = useMediaQuery('(min-width: 640px)', { initializeWithValue: false });
	const fileUrl = uploadFileUrl(data.filename);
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
			{!data.quarantineFile && (
				<Tooltip delay={250}>
					<Link
						aria-label="Download"
						download
						className={buttonStyles({ variant: 'unset', size: 'icon' })}
						href={`/api/v1/files/${data.uuid}/download`}
						rel="noreferrer noopener external"
						variant="unset"
					>
						<Download aria-hidden size={22} />
					</Link>
					<TooltipContent>Download</TooltipContent>
				</Tooltip>
			)}
			<Tooltip delay={250}>
				<Button
					aria-label="Show file information"
					id="file-modal-top-bar-open-in-new-tab"
					size="icon"
					variant="unset"
					onPress={() => setOpenDialog('file-information')}
				>
					<Info aria-hidden size={22} />
				</Button>
				<TooltipContent>File information</TooltipContent>
			</Tooltip>
			{!data.quarantineFile && (
				<>
					<Tooltip delay={250}>
						<Link
							aria-label="Open in new tab"
							className={buttonStyles({ variant: 'unset', size: 'icon' })}
							href={`${import.meta.env.VITE_BASE_API_URL}/${data.filename}`}
							rel="noreferrer noopener external"
							target="_blank"
							variant="unset"
						>
							<ExternalLink aria-hidden size={22} />
						</Link>
						<TooltipContent>Open in new tab</TooltipContent>
					</Tooltip>
					<Tooltip delay={250}>
						<Button aria-label="Share" size="icon" variant="unset" onPress={copyFileLink}>
							<LinkIcon aria-hidden size={22} />
						</Button>
						<TooltipContent>Share</TooltipContent>
					</Tooltip>
					<DialogTrigger key={data.uuid}>
						<Tooltip delay={250}>
							<Button aria-label="Show QR code" size="icon" variant="unset">
								<QrCode aria-hidden size={22} />
							</Button>
							<TooltipContent>Show QR code</TooltipContent>
						</Tooltip>
						{isDesktop ? (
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
									<div className="flex shrink-0 items-center gap-2">
										<Button size="sm" variant="filled" onPress={copyFileLink}>
											Copy link
										</Button>
										<PopoverClose size="sm">Close</PopoverClose>
									</div>
								</div>
							</PopoverContent>
						) : (
							<ModalContent aria-label="Share by QR code" size="sm" isBlurred>
								<ModalHeader title="Share by QR code" description="Scan to open this file" />
								<ModalBody className="items-center">{qrCode}</ModalBody>
								<ModalFooter>
									<Button variant="filled" onPress={copyFileLink}>
										Copy link
									</Button>
								</ModalFooter>
							</ModalContent>
						)}
					</DialogTrigger>
					<Tooltip delay={250}>
						<Button
							aria-label="Regenerate thumbnail"
							size="icon"
							variant="unset"
							isDisabled={data.isOwner !== true || mutation.pending}
							onPress={() =>
								void mutation.run({ operation: 'files', action: 'regenerate', uuids: [data.uuid] })
							}
						>
							<RefreshCw aria-hidden size={22} />
						</Button>
						<TooltipContent>
							{data.isOwner === true
								? 'Regenerate thumbnail'
								: 'Only the owner can regenerate thumbnails'}
						</TooltipContent>
					</Tooltip>
				</>
			)}
			<Tooltip delay={250}>
				<Button
					aria-label="Delete file"
					isDisabled={!canEdit}
					size="icon"
					variant="unset"
					onPress={() => setOpenDialog('delete-file')}
				>
					<Trash2 aria-hidden size={22} />
				</Button>
				<TooltipContent>Delete file</TooltipContent>
			</Tooltip>

			{isAdmin && user?.permissions.canManageFiles && (
				<Tooltip delay={250}>
					<Button
						aria-label={data.quarantineFile ? 'Restore file' : 'Quarantine file'}
						size="icon"
						variant="unset"
						onPress={() => {
							setReason('');
							setOpenDialog('moderate-file');
						}}
					>
						<ShieldAlert aria-hidden size={22} />
					</Button>
					<TooltipContent>{data.quarantineFile ? 'Restore file' : 'Quarantine file'}</TooltipContent>
				</Tooltip>
			)}
			{openDialog === 'moderate-file' && (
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

			<Button aria-label="Close preview" size="icon" variant="unset" onPress={() => setModalItem(null)}>
				<X aria-hidden size={22} />
			</Button>
			<LibraryError error={mutation.error} />
			<DeleteFileDialog uuid={data.uuid} onDelete={() => setModalItem(null)} />
			<FilesMasonryModalInformation data={data} isAdmin={isAdmin} />
		</div>
	);
}
