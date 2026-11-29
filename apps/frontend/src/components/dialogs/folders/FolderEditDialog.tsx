'use client';

import { collectionCardSettingsClassName } from '@/styles/collectionCard';

import { editFolder } from '@/actions/editFolder';
import { DialogContainer } from '@/components/DialogContainer';
import { CollectionActions } from '@/components/library/CollectionActions';
import { FolderManagement } from '@/components/library/FolderManagement';
import { Form } from '@/components/ui/Form';
import { Switch } from '@/components/ui/Switch';
import { TextField } from '@/components/ui/TextField';
import { initialState, isSuccess } from '@/utils/actions';
import type { components } from '@/utils/openapiSchema';
import { useQueryClient } from '@tanstack/react-query';
import { type ElementRef, startTransition, useActionState, useEffect, useRef, useState } from 'react';

type FolderPayload = Omit<components['schemas']['Folder'], 'createdAt' | 'editedAt'>;

export const FolderEditDialog = ({
	data,
	inline = false
}: { readonly data: FolderPayload; readonly inline?: boolean }) => {
	const [isOpen, setIsOpen] = useState(false);
	const queryClient = useQueryClient();
	const [state, formAction, isPending] = useActionState(editFolder.bind(null, data.uuid), initialState);
	const formRef = useRef<ElementRef<'form'>>(null);

	useEffect(() => {
		if (state && isSuccess(state)) {
			setIsOpen(false);
			void queryClient.invalidateQueries({ queryKey: ['library'] });
		}
	}, [state, queryClient]);

	const handleDialogConfirm = () => {
		formRef.current?.requestSubmit();
	};

	return (
		<DialogContainer
			button="Settings"
			title="Folder Settings"
			isOpen={isOpen}
			onOpenChange={setIsOpen}
			onConfirm={handleDialogConfirm}
			confirmText="Save"
			isSubmitting={isPending}
			className={inline ? undefined : collectionCardSettingsClassName}
			hasIcon={false}
		>
			<Form
				// @ts-expect-error - ref is not a valid prop for Form
				ref={formRef}
				onSubmit={event => {
					event.preventDefault();
					const data = new FormData(event.currentTarget);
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
					defaultValue={data.name}
					inputProps={{
						'data-1p-ignore': true,
						autoCapitalize: 'off',
						autoCorrect: 'off',
						spellCheck: 'false'
					}}
					label="Folder name"
					name="name"
					placeholder="Name"
				/>
				<TextField
					autoComplete="off"
					defaultValue={data.description ?? ''}
					inputProps={{
						'data-1p-ignore': true,
						autoCapitalize: 'off',
						autoCorrect: 'off',
						spellCheck: 'false'
					}}
					label="Folder description"
					name="description"
					placeholder="Description"
				/>
				<Switch aria-label="Is Folder NSFW (not safe for work)?" defaultSelected={data.isNSFW} name="isNSFW">
					NSFW?
				</Switch>
			</Form>
			<div className="mt-6 flex flex-col gap-4 border-t border-divider/30 pt-4">
				<FolderManagement uuid={data.uuid} isOwner />
				<CollectionActions compact kind="folders" uuid={data.uuid} name={data.name} />
			</div>
		</DialogContainer>
	);
};
