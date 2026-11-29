'use client';

import { createTag } from '@/actions/createTag';
import { DialogContainer } from '@/components/DialogContainer';
import { EntityPicker } from '@/components/library/EntityPicker';
import { Form } from '@/components/ui/Form';
import { TextField } from '@/components/ui/TextField';
import { initialState, isSuccess } from '@/utils/actions';
import { useQueryClient } from '@tanstack/react-query';
import { type ElementRef, startTransition, useActionState, useEffect, useRef, useState } from 'react';

export const TagCreateDialog = () => {
	const [isOpen, setIsOpen] = useState(false);
	const [selectedTags, setSelectedTags] = useState<string[]>([]);
	const [state, formAction, isPending] = useActionState(createTag.bind(null, selectedTags), initialState);
	const queryClient = useQueryClient();
	const formRef = useRef<ElementRef<'form'>>(null);

	useEffect(() => {
		if (state && isSuccess(state)) {
			void queryClient.invalidateQueries({ queryKey: ['tags'] });
			void queryClient.invalidateQueries({ queryKey: ['library'] });
			setSelectedTags([]);
			setIsOpen(false);
		}
	}, [queryClient, state]);

	const handleDialogConfirm = () => {
		formRef.current?.requestSubmit();
	};

	return (
		<DialogContainer
			button="Create Tag"
			title="Create tag"
			description="Tags help you organize and find files across folders."
			isOpen={isOpen}
			onOpenChange={setIsOpen}
			onConfirm={handleDialogConfirm}
			confirmText="Create"
			isSubmitting={isPending}
			isDismissable={false}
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
				<EntityPicker
					kind="tags"
					label="Parent tags (optional)"
					selected={selectedTags}
					onChange={setSelectedTags}
				/>
				<p className="text-xs text-default">
					Choose broader tags to group this tag under. Filtering by a parent also finds files tagged with its
					descendants. Leave blank for a standalone tag.
				</p>
				<TextField
					autoComplete="off"
					inputProps={{
						'data-1p-ignore': true,
						autoCapitalize: 'off',
						autoCorrect: 'off',
						spellCheck: 'false'
					}}
					label="Tag name"
					name="name"
					placeholder="Name"
				/>
			</Form>
		</DialogContainer>
	);
};
