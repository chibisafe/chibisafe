import { PageHeader } from '@/components/PageHeader';
import { UploadFilesButton } from '@/components/UploadFilesButton';
import { useViewer } from '@/hooks/useViewer';
import type { ReactNode } from 'react';

export function UploadsHeader({
	summary = 'Loading files…',
	title = 'All you own',
	folderUuid,
	tagUuid,
	actions
}: {
	readonly summary?: ReactNode;
	readonly title?: string;
	readonly folderUuid?: string;
	readonly tagUuid?: string;
	readonly actions?: ReactNode;
}) {
	const user = useViewer();
	return (
		<PageHeader
			label={folderUuid ? 'Folders' : tagUuid ? 'Tags' : 'Files'}
			title={title}
			summary={summary}
			actions={
				<>
					{actions}
					<UploadFilesButton
						isDisabled={!user?.permissions.canUploadFiles}
						folderUuid={folderUuid}
						tagUuid={tagUuid}
					/>
				</>
			}
		/>
	);
}
