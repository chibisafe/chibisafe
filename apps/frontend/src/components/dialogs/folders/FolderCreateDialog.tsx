'use client';

import { createFolder } from '@/actions/createFolder';
import { DialogContainer } from '@/components/DialogContainer';
import { Form } from '@/components/ui/Form';
import { Switch } from '@/components/ui/Switch';
import { TextField } from '@/components/ui/TextField';
import { initialState, isSuccess } from '@/utils/actions';
import { useQueryClient } from '@tanstack/react-query';
import { type ElementRef, startTransition, useActionState, useEffect, useRef, useState } from 'react';

export const FolderCreateDialog = () => {
	const [isOpen, setIsOpen] = useState(false);
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [isNSFW, setIsNSFW] = useState(false);
	const queryClient = useQueryClient();
	const [state, formAction, isPending] = useActionState(createFolder, initialState);
	const formRef = useRef<ElementRef<'form'>>(null);

	useEffect(() => {
		if (state && isSuccess(state)) {
			setName('');
			setDescription('');
			setIsNSFW(false);
			setIsOpen(false);
			void queryClient.invalidateQueries({ queryKey: ['library'] });
		}
	}, [state, queryClient]);

	const handleDialogConfirm = () => {
		formRef.current?.requestSubmit();
	};

	return (
		<DialogContainer
			button="Create Folder"
			description="Create a new folder"
			isOpen={isOpen}
			onOpenChange={setIsOpen}
			onConfirm={handleDialogConfirm}
			isSubmitting={isPending}
			confirmText="Create"
		>
			<Form
				// @ts-expect-error - ref is not a valid prop for Form
				ref={formRef}
				onSubmit={event => {
					event.preventDefault();
					const data = new FormData(event.currentTarget);
					// Dispatch explicitly so React does not reset the form after a failed action result.
					startTransition(() => formAction(data));
				}}
				className="flex flex-col gap-4"
				validationErrors={state?.errors ?? {}}
			>
				{state?.errors?.root ? (
					<div className="text-center text-sm text-red-600" role="alert">
						{state.errors.root}
					</div>
				) : null}
				<TextField
					autoComplete="off"
					inputProps={{
						'data-1p-ignore': true,
						autoCapitalize: 'off',
						autoCorrect: 'off',
						spellCheck: 'false'
					}}
					label="Folder name"
					name="name"
					value={name}
					onChange={setName}
					placeholder="Name"
				/>
				<TextField
					autoComplete="off"
					inputProps={{
						'data-1p-ignore': true,
						autoCapitalize: 'off',
						autoCorrect: 'off',
						spellCheck: 'false'
					}}
					label="Folder description"
					name="description"
					value={description}
					onChange={setDescription}
					placeholder="Description"
				/>
				<Switch name="isNSFW" isSelected={isNSFW} onChange={setIsNSFW}>
					NSFW
				</Switch>
			</Form>
		</DialogContainer>
	);
};
