'use client';

import { createIpBan } from '@/actions/createIpBan';
import { DialogContainer } from '@/components/DialogContainer';
import { Form } from '@/components/ui/Form';
import { TextField } from '@/components/ui/TextField';
import { initialState, isSuccess } from '@/utils/actions';
import { type ElementRef, useActionState, useEffect, useRef, useState } from 'react';

export const IpBanCreateDialog = () => {
	const [isOpen, setIsOpen] = useState(false);
	const [state, formAction, isPending] = useActionState(createIpBan, initialState);
	const formRef = useRef<ElementRef<'form'>>(null);

	useEffect(() => {
		if (state && isSuccess(state)) {
			setIsOpen(false);
		}
	}, [state]);

	const handleDialogConfirm = () => {
		formRef.current?.requestSubmit();
	};

	return (
		<DialogContainer
			button="Ban new IP"
			description="The submitted IP will be banned and won't be able to use the service until unbanned."
			isOpen={isOpen}
			onOpenChange={setIsOpen}
			onConfirm={handleDialogConfirm}
			isSubmitting={isPending}
			confirmText="Confirm"
		>
			<Form
				// @ts-expect-error - ref is not a valid prop for Form
				ref={formRef}
				action={formAction}
				className="flex flex-col gap-4"
				key={state?.ok?.toString()}
				validationErrors={state?.errors ?? {}}
			>
				{state?.errors?.root ? (
					<div className="text-center text-sm text-red-600" role="alert">
						{state.errors.root}
					</div>
				) : null}
				<TextField
					aria-label="IP address"
					autoComplete="off"
					inputProps={{
						'data-1p-ignore': true,
						autoCapitalize: 'off',
						autoCorrect: 'off',
						spellCheck: 'false'
					}}
					label="IP address"
					name="ip"
					placeholder="IP address"
				/>
				<TextField
					aria-label="Reason"
					autoComplete="off"
					inputProps={{
						'data-1p-ignore': true,
						autoCapitalize: 'off',
						autoCorrect: 'off',
						spellCheck: 'false'
					}}
					label="Reason"
					name="reason"
					placeholder="Reason"
				/>
			</Form>
		</DialogContainer>
	);
};
