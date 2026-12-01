'use client';

import { Link } from '@tanstack/react-router';

import { FileSourceInformation } from '@/components/Masonries/files/FileSourceInformation';
import { FileMemberships } from '@/components/library/FileMemberships';
import { LibraryError } from '@/components/library/LibraryError';
import { TextField } from '@/components/ui/TextField';
import { openAPIClient } from '@/lib/openAPIClient';
import { type FileWithFileMetadata, fileMasonryModalItemAtom, fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { openDialogAtom } from '@/store/openDialog';
import { formatBytes } from '@/utils/file';
import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useSetAtom } from 'jotai';
import { LoaderCircle } from 'lucide-react';

export function FileInformationContent({
	data: initialData,
	isAdmin = false,
	enabled = true
}: { readonly data: FileWithFileMetadata; readonly isAdmin?: boolean; readonly enabled?: boolean }) {
	const setOpenDialog = useSetAtom(openDialogAtom);
	const setModalItem = useSetAtom(fileMasonryModalItemAtom);
	const setSelection = useSetAtom(fileMasonrySelectionAtom);
	const canLoadDetails = initialData.isOwner === true;
	const detail = useQuery({
		queryKey: ['library', 'file', initialData.uuid],
		enabled: enabled && canLoadDetails,
		queryFn: async ({ signal }) => {
			const { data, error } = await openAPIClient.GET('/api/v1/files/{uuid}', {
				params: { path: { uuid: initialData.uuid } },
				signal
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load file information.');
			return data;
		}
	});
	const data = canLoadDetails ? (detail.data ?? initialData) : initialData;
	const isLoadingDetails = enabled && canLoadDetails && detail.isPending;
	return (
		<div className="relative space-y-4">
			{canLoadDetails && <LibraryError error={detail.error} retry={() => void detail.refetch()} />}
			{isLoadingDetails && isAdmin && (
				<output className="pointer-events-none absolute top-0 right-0 text-muted-foreground">
					<LoaderCircle aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
					<span className="sr-only">Loading file details…</span>
				</output>
			)}
			{canLoadDetails && (detail.data || (isLoadingDetails && !isAdmin)) && (
				<FileMemberships
					key={`memberships:${data.uuid}`}
					uuid={data.uuid}
					folders={detail.data?.folders ?? []}
					tags={detail.data?.tags ?? []}
					canEdit={!isAdmin && initialData.isOwner === true}
					loading={isLoadingDetails}
				/>
			)}

			{!isAdmin && initialData.isOwner === false && (
				<div className="space-y-1">
					<p className="text-sm text-highlight">Ownership</p>
					<p className="text-sm text-default">Shared. This file belongs to another account.</p>
				</div>
			)}
			{isAdmin && data.quarantineFile && (
				<>
					<TextField
						isReadOnly
						label="Quarantine reason"
						value={data.quarantineFile.reason || 'No reason provided'}
					/>
					<TextField
						isReadOnly
						label="Quarantined at"
						value={format(data.quarantineFile.createdAt, 'yyyy-MM-dd HH:mm:ss')}
					/>
				</>
			)}
			<TextField
				isReadOnly
				isDisabled={!data.fileMetadata?.originalFilename}
				label="Original Filename"
				value={data.fileMetadata?.originalFilename || 'Unavailable'}
			/>
			<FileSourceInformation
				key={`source:${data.uuid}`}
				uuid={data.uuid}
				metadata={data.fileMetadata}
				canEdit={initialData.isOwner === true}
				loading={isLoadingDetails || (canLoadDetails && !detail.data)}
				isAdmin={isAdmin}
				onBrowse={() => {
					setSelection([]);
					setOpenDialog(null);
					setModalItem(null);
				}}
			/>
			<TextField isReadOnly label="File Type" value={data.fileMetadata?.mimeType ?? ''} />
			<TextField isReadOnly label="File Size" value={formatBytes(data.fileMetadata?.size ?? 0)} />

			<TextField isReadOnly label="Uploaded At" value={format(data.createdAt as string, 'yyyy-MM-dd HH:mm:ss')} />
			{isAdmin && (
				<div className="space-y-1">
					<p className="text-sm text-muted-foreground">Uploader</p>
					{initialData.user ? (
						<Link
							to="/admin/files"
							search={{ userUuid: initialData.user.uuid }}
							onClick={() => {
								setOpenDialog(null);
								setModalItem(null);
							}}
							className="inline-flex min-h-11 items-center text-sm text-accent underline underline-offset-2"
						>
							{initialData.user.username}
						</Link>
					) : (
						<p className="text-sm">Uploader unavailable</p>
					)}
				</div>
			)}
			{isAdmin && data.fileMetadata?.ip ? (
				<div className="space-y-1">
					<p className="text-sm text-muted-foreground">IP address</p>
					<Link
						to="/admin/files"
						search={{ ip: data.fileMetadata.ip }}
						onClick={() => {
							setOpenDialog(null);
							setModalItem(null);
						}}
						className="inline-flex min-h-11 items-center break-all text-sm text-accent underline underline-offset-2"
					>
						{data.fileMetadata.ip}
					</Link>
				</div>
			) : (
				<TextField
					isReadOnly
					isDisabled={!data.fileMetadata?.ip}
					label="IP address"
					value={data.fileMetadata?.ip || 'Unavailable'}
				/>
			)}
			<details className="text-sm">
				<summary className="cursor-pointer py-3 text-highlight">Technical details</summary>
				<div className="space-y-4 pt-2">
					<TextField isReadOnly label="UUID" value={data.uuid} />
					<TextField isReadOnly label="Stored filename" value={data.filename} />
					<TextField
						isReadOnly
						isDisabled={!data.fileMetadata?.hash}
						label="File hash"
						value={data.fileMetadata?.hash || 'Unavailable'}
					/>
				</div>
			</details>
		</div>
	);
}
