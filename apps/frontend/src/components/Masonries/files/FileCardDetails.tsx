import { Button } from '@/components/ui/Button';
import { ModalBody, ModalClose, ModalContent, ModalFooter, ModalHeader, ModalTitle } from '@/components/ui/Modal';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { formatBytes } from '@/utils/file';
import { getFileDisplayName } from '@/utils/filesBrowser';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

export function FileCardDetails({ file, isAdmin }: { readonly file: FileWithFileMetadata; readonly isAdmin: boolean }) {
	const name = getFileDisplayName(file);
	const [uploaderOpen, setUploaderOpen] = useState(false);
	const showUploader = isAdmin || file.isOwner === false;
	return (
		<div className="min-w-0 px-3 py-3 transition-colors duration-150 ease-out group-hover/file-card:bg-white/5 group-focus-within/file-card:bg-white/5 motion-reduce:transition-none">
			<p
				className={
					file.quarantineFile
						? 'line-clamp-2 wrap-anywhere text-sm font-medium text-highlight'
						: 'truncate text-sm font-medium text-highlight'
				}
				title={name}
			>
				{name}
			</p>
			<p className="mt-1 flex flex-wrap gap-x-1 text-xs leading-5 text-muted-foreground tabular-nums">
				<span>{file.fileMetadata ? formatBytes(file.fileMetadata.size) : 'Size unavailable'}</span>
				<span aria-hidden>·</span>
				<time dateTime={file.createdAt} title={new Date(file.createdAt).toLocaleString()}>
					{new Date(file.createdAt).toLocaleDateString(undefined, {
						month: 'short',
						day: 'numeric',
						year: 'numeric'
					})}
				</time>
			</p>
			{showUploader &&
				(file.user ? (
					<>
						{isAdmin ? (
							<Link
								to="/admin/files"
								search={{ userUuid: file.user.uuid }}
								className="mt-1 inline-flex min-h-11 max-w-full items-center rounded text-xs text-muted-foreground underline decoration-current/40 underline-offset-2 outline-none transition-colors hover:text-highlight focus-visible:ring-2 focus-visible:ring-accent"
							>
								<span className="truncate">{file.user.username}</span>
							</Link>
						) : (
							<Button
								variant="unset"
								static
								className="mt-1 min-h-11 max-w-full justify-start p-0 text-xs text-muted-foreground underline decoration-current/40 underline-offset-2 hover:text-highlight"
								onPress={() => setUploaderOpen(true)}
							>
								<span className="truncate">{file.user.username}</span>
							</Button>
						)}
						{uploaderOpen && (
							<ModalContent
								isOpen
								onOpenChange={setUploaderOpen}
								size="sm"
								aria-label="Uploader details"
								closeButton={false}
							>
								<ModalHeader className="p-6">
									<ModalTitle className="text-balance text-lg font-semibold text-highlight">
										Uploader
									</ModalTitle>
								</ModalHeader>
								<ModalBody>
									<dl className="space-y-4 text-sm">
										<div>
											<dt className="text-xs text-muted-foreground">Username</dt>
											<dd className="mt-1 break-words text-highlight">{file.user.username}</dd>
										</div>
										<div>
											<dt className="text-xs text-muted-foreground">Joined</dt>
											<dd className="mt-1 text-highlight tabular-nums">
												<time dateTime={file.user.createdAt}>
													{new Date(file.user.createdAt).toLocaleDateString()}
												</time>
											</dd>
										</div>
									</dl>
								</ModalBody>
								<ModalFooter>
									<ModalClose>Done</ModalClose>
								</ModalFooter>
							</ModalContent>
						)}
					</>
				) : (
					<p className="mt-2 text-xs text-muted-foreground">Uploader unavailable</p>
				))}
		</div>
	);
}
