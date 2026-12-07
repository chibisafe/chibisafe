'use client';

import { DialogContainer } from '@/components/DialogContainer';
import { Form } from '@/components/ui/Form';
import { type ActionResult, initialState, isSuccess } from '@/utils/actions';
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, startTransition, useActionState, useId, useState } from 'react';

export function CollectionCreateDialog({
	kind,
	create,
	onCreated,
	children
}: {
	kind: 'Folder' | 'Tag';
	create: (state: ActionResult<null>, data: FormData) => Promise<ActionResult<null>>;
	onCreated: () => void;
	children: ReactNode;
}) {
	const [isOpen, setIsOpen] = useState(false);
	const formId = useId();
	const queryClient = useQueryClient();
	const [state, formAction, isPending] = useActionState<ActionResult<null>, FormData>(async (previous, data) => {
		const result = await create(previous, data);
		if (isSuccess(result)) {
			onCreated();
			setIsOpen(false);
			void queryClient.invalidateQueries({ queryKey: ['library'] });
		}
		return result;
	}, initialState);

	return (
		<DialogContainer
			button={`Create ${kind}`}
			title={`Create ${kind.toLowerCase()}`}
			isOpen={isOpen}
			onOpenChange={setIsOpen}
			isSubmitting={isPending}
			confirmText="Create"
			confirmForm={formId}
		>
			<Form
				id={formId}
				onSubmit={event => {
					event.preventDefault();
					if (isPending) return;
					const data = new FormData(event.currentTarget);
					// Dispatch explicitly to preserve the form after a failed action result.
					startTransition(() => formAction(data));
				}}
				className="flex flex-col gap-4"
				validationErrors={state.errors ?? {}}
			>
				{state.errors?.root && (
					<div className="text-center text-sm text-red-600" role="alert">
						{state.errors.root}
					</div>
				)}
				{children}
			</Form>
		</DialogContainer>
	);
}
