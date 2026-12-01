'use client';

import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/Sheet';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { openDialogAtom } from '@/store/openDialog';
import { useAtom } from 'jotai';
import { FileInformationContent } from './FileInformationContent';

export function FilesMasonryModalInformation({
	data,
	isAdmin = false
}: { readonly data: FileWithFileMetadata; readonly isAdmin?: boolean }) {
	const [openDialog, setOpenDialog] = useAtom(openDialogAtom);
	return (
		<Sheet isOpen={openDialog === 'file-information'} onOpenChange={value => (value ? null : setOpenDialog(null))}>
			<SheetContent classNames={{ content: 'max-w-sm border-border bg-card dark:bg-card' }}>
				<SheetHeader>File Information</SheetHeader>
				<SheetBody>
					<FileInformationContent data={data} isAdmin={isAdmin} enabled={openDialog === 'file-information'} />
				</SheetBody>
				<SheetFooter aria-hidden />
			</SheetContent>
		</Sheet>
	);
}
