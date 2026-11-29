'use client';

import { useQueryClient } from '@tanstack/react-query';

import { createRole } from '@/actions/createRole';
import { DialogContainer } from '@/components/DialogContainer';
import { Form } from '@/components/ui/Form';
import { TextField } from '@/components/ui/TextField';
import { initialState, isSuccess } from '@/utils/actions';
import { type ElementRef, useActionState, useEffect, useRef, useState } from 'react';

export const CreateRoleDialog = () => {
	const client = useQueryClient();
	const [isOpen, setIsOpen] = useState(false);
	const [state, formAction, isPending] = useActionState(createRole, initialState);
	const formRef = useRef<ElementRef<'form'>>(null);

	useEffect(() => {
		if (state && isSuccess(state)) {
			setIsOpen(false);
			void client.invalidateQueries({ queryKey: ['admin', 'roles'] });
		}
	}, [state, client]);

	const handleDialogConfirm = () => {
		formRef.current?.requestSubmit();
	};

	return (
		<DialogContainer
			button="New role"
			title="Create new role"
			description="Use this form to create a new role and be able to later assign permissions and storage quotas to it."
			isOpen={isOpen}
			onOpenChange={setIsOpen}
			onConfirm={handleDialogConfirm}
			confirmText="Create role"
			isSubmitting={isPending}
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
					aria-label="name"
					autoComplete="off"
					inputProps={{
						'data-1p-ignore': true,
						autoCapitalize: 'off',
						autoCorrect: 'off',
						spellCheck: 'false'
					}}
					label="New role name"
					name="name"
					placeholder="Name"
				/>
			</Form>
		</DialogContainer>
	);
};
