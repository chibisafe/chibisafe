import { DialogContainer } from '@/components/DialogContainer';
import { CollectionInput } from '@/components/library/CollectionInput';
import { LibraryError } from '@/components/library/LibraryError';
import { Form } from '@/components/ui/Form';
import { TextField } from '@/components/ui/TextField';
import { type CollectionChoice, useCollectionChoices } from '@/hooks/useCollectionChoices';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { useViewer } from '@/hooks/useViewer';
import { collectionCardSettingsClassName } from '@/styles/collectionCard';
import { tagQueryOptions } from '@/utils/navigationQueries';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';

export function TagEditDialog({ uuid }: { readonly uuid: string }) {
	const [isOpen, setIsOpen] = useState(false);
	const [draft, setDraft] = useState<{ name: string; parents: CollectionChoice[] } | null>(null);
	const [submitted, setSubmitted] = useState(false);
	const viewer = useViewer();
	const query = useQuery({ ...tagQueryOptions(viewer!.uuid, uuid), enabled: isOpen });
	const choices = useCollectionChoices('tags', isOpen);
	const mutation = useLibraryMutation();
	const formId = useId();
	const values = draft ?? query.data;
	const canSave = !!values?.name.trim() && !query.isError && !query.isPending && !mutation.pending;

	async function save() {
		if (!canSave || !values) return;
		setSubmitted(true);
		const saved = await mutation.run({
			operation: 'tag-edit',
			uuid,
			name: values.name,
			parents: values.parents.map(parent => parent.uuid)
		});
		if (saved) setIsOpen(false);
	}

	return (
		<DialogContainer
			button="Settings"
			title="Tag settings"
			description="Update the tag name and its parent tags."
			hasIcon={false}
			isOpen={isOpen}
			onOpenChange={open => {
				if (mutation.pending) return;
				if (open) {
					setDraft(null);
					setSubmitted(false);
				}
				setIsOpen(open);
			}}
			className={collectionCardSettingsClassName}
			isSubmitting={mutation.pending}
			isConfirmDisabled={!canSave}
			onConfirm={() => {
				const form = document.getElementById(formId);
				if (form instanceof HTMLFormElement) form.requestSubmit();
			}}
		>
			{isOpen && (
				<Form
					id={formId}
					className="flex flex-col gap-4"
					onSubmit={event => {
						event.preventDefault();
						void save();
					}}
				>
					<LibraryError error={query.error} retry={() => void query.refetch()} />
					<LibraryError error={submitted ? mutation.error : null} />
					{query.isPending ? <output>Loading tag settings…</output> : null}
					{values && (
						<>
							<CollectionInput
								kind="tags"
								label="Parent tags (optional)"
								selected={values.parents}
								excludedUuids={[uuid]}
								disabled={mutation.pending || query.isError}
								onChange={async (parentUuid, action) => {
									setDraft({
										name: values.name,
										parents:
											action === 'add'
												? [
														...values.parents,
														choices.data?.find(parent => parent.uuid === parentUuid) ?? {
															uuid: parentUuid,
															name: parentUuid
														}
													]
												: values.parents.filter(parent => parent.uuid !== parentUuid)
									});
									return true;
								}}
							/>
							<p className="text-xs text-default">
								Choose broader tags to group this tag under. Filtering by a parent also finds files
								tagged with its descendants. Leave blank for a standalone tag.
							</p>
							<TextField
								label="Tag name"
								name="name"
								autoComplete="off"
								isRequired
								isDisabled={mutation.pending || query.isError}
								value={values.name}
								onChange={name => setDraft({ name, parents: values.parents })}
							/>
						</>
					)}
				</Form>
			)}
		</DialogContainer>
	);
}
