import { DialogContainer } from '@/components/DialogContainer';
import { LibraryError } from '@/components/library/LibraryError';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { openDialogAtom } from '@/store/openDialog';
import { useAtom } from 'jotai';
export function DeleteFileDialog({ uuid, onDelete }: { uuid: string; onDelete: () => void }) {
	const [openDialog, setOpenDialog] = useAtom(openDialogAtom);
	const mutation = useLibraryMutation();
	return (
		<DialogContainer
			title="Delete file"
			description="Permanently delete this file from all folders and tags? This cannot be undone."
			isOpen={openDialog === 'delete-file'}
			onOpenChange={open => {
				if (!open && !mutation.pending) setOpenDialog(null);
			}}
			isSubmitting={mutation.pending}
			confirmText="Delete"
			onConfirm={() =>
				void mutation.run({ operation: 'files', action: 'delete', uuids: [uuid] }).then(ok => {
					if (ok) {
						setOpenDialog(null);
						onDelete();
					}
				})
			}
		>
			<LibraryError error={mutation.error} />
		</DialogContainer>
	);
}
