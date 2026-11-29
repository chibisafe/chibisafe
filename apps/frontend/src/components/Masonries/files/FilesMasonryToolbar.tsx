'use client';

import { useViewer } from '@/hooks/useViewer';
import { canSelectFile } from '@/utils/fileSelection';

import { UploadFilesButton } from '@/components/UploadFilesButton';
import { FileActions } from '@/components/library/FileActions';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { fileMasonryModalItemsAtom } from '@/store/filesMasonry';
import { fileMasonryMobileSelectionActiveAtom, fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { SearchIcon } from 'lucide-react';

export function FilesMasonryToolbar({
	isAdmin,
	tagUuid,
	folderUuid
}: {
	readonly isAdmin?: boolean;
	readonly tagUuid?: string;
	readonly folderUuid?: string;
}) {
	const [selection, setSelection] = useAtom(fileMasonrySelectionAtom);
	const items = useAtomValue(fileMasonryModalItemsAtom);
	const user = useViewer();
	return (
		<>
			<div className="flex items-center gap-2">
				<MobileSelectionButton />
				<div className="flex min-w-0 flex-1 gap-2">
					<TextField className="min-w-0 flex-1" placeholder="Search..." />
					<Button size="icon" variant="outline">
						<SearchIcon aria-hidden data-slot="icon" />
					</Button>
				</div>
				{!isAdmin && <UploadFilesButton tagUuid={tagUuid} folderUuid={folderUuid} />}
			</div>
			<FileActions
				files={items ?? []}
				uuids={selection}
				onComplete={() => setSelection([])}
				onSelectAll={() =>
					setSelection(
						items
							?.filter(file => canSelectFile(file, Boolean(user?.permissions.canManageFiles)))
							.map(file => file.uuid) ?? []
					)
				}
				canEdit={
					Boolean(user?.permissions.canManageFiles) ||
					selection.every(uuid => items?.find(file => file.uuid === uuid)?.isOwner === true)
				}
				canRegenerate={selection.every(uuid => items?.find(file => file.uuid === uuid)?.isOwner === true)}
			/>
		</>
	);
}

export const MobileSelectionButton = () => {
	const setSelection = useSetAtom(fileMasonrySelectionAtom);
	const [isMobileSelectionActive, setIsMobileSelectionActive] = useAtom(fileMasonryMobileSelectionActiveAtom);

	const items = useAtomValue(fileMasonryModalItemsAtom);
	const user = useViewer();
	if (!items?.some(file => canSelectFile(file, Boolean(user?.permissions.canManageFiles)))) return null;

	return (
		<Button
			className="lg:hidden"
			onPress={() => {
				setIsMobileSelectionActive(value => !value);
				if (isMobileSelectionActive) {
					setSelection([]);
				}
			}}
		>
			{isMobileSelectionActive ? 'Stop selecting' : 'Select'}
		</Button>
	);
};
