'use client';

import { unbanIp } from '@/actions/unbanIp';
import { DialogContainer } from '@/components/DialogContainer';
import { openDialogAtom } from '@/store/openDialog';
import { initialState, isSuccess } from '@/utils/actions';
import { useAtom } from 'jotai';
import { useActionState, useEffect } from 'react';

export const UnbanIpDialog = ({ uuid }: { uuid: string }) => {
	const [openDialog, setOpenDialog] = useAtom(openDialogAtom);
	const [state, formAction, isPending] = useActionState(unbanIp, initialState);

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
			title="Unban IP"
			description="This will let the affected IP interact with chibisafe services again. Are you sure?"
			isOpen={openDialog === 'unban-ip'}
			onOpenChange={() => setOpenDialog(null)}
			onConfirm={handleDialogConfirm}
			isSubmitting={isPending}
		/>
	);
};
