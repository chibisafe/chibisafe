'use client';

import { Button } from '@/components/ui/Button';
import { Modal, ModalBody, ModalContent, ModalHeader, ModalTitle } from '@/components/ui/Modal';
import { useViewer } from '@/hooks/useViewer';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { getFileDisplayName } from '@/utils/filesBrowser';
import { Link } from '@tanstack/react-router';

export function FileQuarantineNotice({
	file,
	className
}: {
	readonly file: FileWithFileMetadata;
	readonly className?: string;
}) {
	const viewer = useViewer();
	return (
		<Modal>
			<Button
				aria-label={`Quarantine information for ${getFileDisplayName(file)}`}
				className={className}
				variant="unset"
				static
			/>
			<ModalContent size="lg" isBlurred aria-label="File quarantined">
				{({ close }) => (
					<>
						<ModalHeader>
							<ModalTitle className="text-lg font-semibold text-highlight">File quarantined</ModalTitle>
						</ModalHeader>
						<ModalBody className="gap-3 pb-6 text-sm">
							<p>This file is unavailable while quarantined.</p>
							<p className="whitespace-pre-wrap wrap-anywhere">
								Reason: {file.quarantineFile?.reason?.trim() || 'No reason was provided.'}
							</p>
							{viewer?.permissions.canManageFiles ? (
								<p className="text-muted-foreground">
									View additional details and manage this file{' '}
									<Link
										to="/admin/quarantine"
										onClick={close}
										className="rounded text-highlight underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-accent"
									>
										here
									</Link>
									.
								</p>
							) : (
								<p className="text-muted-foreground">
									Contact an administrator for additional details or to review this file.
								</p>
							)}
						</ModalBody>
					</>
				)}
			</ModalContent>
		</Modal>
	);
}
