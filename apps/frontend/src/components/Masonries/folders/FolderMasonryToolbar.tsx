'use client';

import { FolderCreateDialog } from '@/components/dialogs/folders/FolderCreateDialog';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { folderMasonryMobileSelectionActiveAtom, folderMasonrySelectionAtom } from '@/store/foldersMasonry';
import { useAtom, useSetAtom } from 'jotai';
import { SearchIcon } from 'lucide-react';

export function FolderMasonryToolbar() {
	return (
		<div className="flex gap-2 justify-between">
			<MobileSelectionButton />
			<div className="flex gap-2">
				<TextField placeholder="Search..." />
				<Button size="icon" variant="outline">
					<SearchIcon aria-hidden data-slot="icon" />
				</Button>
			</div>
			<FolderCreateDialog />
		</div>
	);
}

const MobileSelectionButton = () => {
	const setSelection = useSetAtom(folderMasonrySelectionAtom);
	const [isMobileSelectionActive, setIsMobileSelectionActive] = useAtom(folderMasonryMobileSelectionActiveAtom);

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
