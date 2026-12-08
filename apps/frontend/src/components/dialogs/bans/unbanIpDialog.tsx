'use client';

import { unbanIp } from '@/actions/unbanIp';
import { DialogContainer } from '@/components/DialogContainer';
import { useSiteName } from '@/hooks/useSiteName';
import { openDialogAtom } from '@/store/openDialog';
import { initialState, isSuccess } from '@/utils/actions';
import { useAtom } from 'jotai';
import { useActionState, useEffect } from 'react';

export const UnbanIpDialog = ({ uuid }: { uuid: string }) => {
	const siteName = useSiteName();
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
			description={`This will let the affected IP access ${siteName} again. Are you sure?`}
			isOpen={openDialog === 'unban-ip'}
			onOpenChange={() => setOpenDialog(null)}
			onConfirm={handleDialogConfirm}
			isSubmitting={isPending}
		/>
	);
};
