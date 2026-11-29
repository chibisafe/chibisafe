'use client';

import { purgeIp } from '@/actions/purgeIp';
import { DialogContainer } from '@/components/DialogContainer';
import { openDialogAtom } from '@/store/openDialog';
import { initialState, isSuccess } from '@/utils/actions';
import { useAtom } from 'jotai';
import { useActionState, useEffect } from 'react';

export const PurgeIpDialog = ({ uuid }: { uuid: string }) => {
	const [openDialog, setOpenDialog] = useAtom(openDialogAtom);
	const [state, formAction, isPending] = useActionState(purgeIp, initialState);

	useEffect(() => {
		if (state && isSuccess(state)) {
			setOpenDialog(null);
		}
	}, [state, setOpenDialog]);

	const handleDialogConfirm = () => {
		formAction(uuid);
	};

	return (
		<DialogContainer
			title="Purge IP files"
			description="This action will delete ALL files uploaded by this IP. This action is not reversible."
			isOpen={openDialog === 'purge-ip-files'}
			onOpenChange={() => setOpenDialog(null)}
			onConfirm={handleDialogConfirm}
			confirmText="Purge IP"
			isSubmitting={isPending}
		/>
	);
};
