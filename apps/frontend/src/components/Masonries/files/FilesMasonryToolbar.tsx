'use client';

import { useViewer } from '@/hooks/useViewer';
import { canSelectFile } from '@/utils/fileSelection';

import { FileActions } from '@/components/library/FileActions';
import { Button } from '@/components/ui/Button';
import { fileMasonryModalItemsAtom } from '@/store/filesMasonry';
import { fileMasonryMobileSelectionActiveAtom, fileMasonrySelectionAtom } from '@/store/filesMasonry';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';

export function FilesMasonryToolbar() {
	const [selection, setSelection] = useAtom(fileMasonrySelectionAtom);
	const items = useAtomValue(fileMasonryModalItemsAtom);
	const user = useViewer();
	return (
		<>
			<MobileSelectionButton />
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
