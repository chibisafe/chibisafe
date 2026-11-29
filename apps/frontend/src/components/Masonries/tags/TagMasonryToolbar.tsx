'use client';

import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { tagMasonryMobileSelectionActiveAtom, tagMasonrySelectionAtom } from '@/store/tagsMasonry';
import { useAtom, useSetAtom } from 'jotai';
import { SearchIcon } from 'lucide-react';
import { TagCreateDialog } from '../../dialogs/tags/TagCreateDialog';

export function TagMasonryToolbar() {
	return (
		<div className="flex gap-2 justify-between">
			<MobileSelectionButton />
			<div className="flex gap-2">
				<TextField placeholder="Search..." />
				<Button size="icon" variant="outline">
					<SearchIcon aria-hidden data-slot="icon" />
				</Button>
			</div>
			<TagCreateDialog />
		</div>
	);
}

const MobileSelectionButton = () => {
	const setSelection = useSetAtom(tagMasonrySelectionAtom);
	const [isMobileSelectionActive, setIsMobileSelectionActive] = useAtom(tagMasonryMobileSelectionActiveAtom);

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
