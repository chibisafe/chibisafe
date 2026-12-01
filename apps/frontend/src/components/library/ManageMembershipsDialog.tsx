import { DialogContainer } from '@/components/DialogContainer';
import { Button } from '@/components/ui/Button';
import { useCollectionChoices } from '@/hooks/useCollectionChoices';
import { useLibraryMutation } from '@/hooks/useLibrary';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { loadFileMemberships } from '@/utils/libraryQueries';
import { type MembershipIntent, getMembershipChanges, getMembershipChips } from '@/utils/membershipChanges';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CollectionInput } from './CollectionInput';
import { LibraryError } from './LibraryError';
import { MembershipFilePreviews } from './MembershipFilePreviews';

export function ManageMembershipsDialog({
	uuids,
	selectedFiles,
	onClose,
	onComplete
}: {
	uuids: string[];
	selectedFiles: readonly FileWithFileMetadata[];
	onClose: () => void;
	onComplete: () => void;
}) {
	const [intents, setIntents] = useState({
		folders: new Map<string, MembershipIntent>(),
		tags: new Map<string, MembershipIntent>()
	});
	const mutation = useLibraryMutation();
	const [saving, setSaving] = useState(false);
	const folders = useCollectionChoices('folders');
	const tags = useCollectionChoices('tags');
	const memberships = useQuery({
		queryKey: ['library', 'memberships', uuids],
		queryFn: ({ signal }) => loadFileMemberships(uuids, signal),
		staleTime: Number.POSITIVE_INFINITY,
		refetchOnMount: 'always',
		refetchOnWindowFocus: false
	});
	const files = memberships.data ?? [];
	const groups = (['folders', 'tags'] as const).map(kind => ({
		kind,
		chips: getMembershipChips(files, kind, intents[kind]),
		changes: getMembershipChanges(files, kind, intents[kind]),
		choices: kind === 'folders' ? folders : tags
	}));
	const changes = groups.flatMap(group =>
		group.changes.map(change => ({
			kind: group.kind,
			target: change.collection.uuid,
			action: change.action,
			files: change.files
		}))
	);
	const disabled = saving || memberships.isFetching || memberships.isError || !memberships.data;

	async function save() {
		if (disabled || !changes.length) return;
		setSaving(true);
		try {
			const saved = await mutation.run({
				operation: 'membership-batch',
				changes
			});
			if (saved) onComplete();
			// Refresh even after a transport failure: earlier requests may have succeeded.
			else await memberships.refetch();
		} finally {
			setSaving(false);
		}
	}

	return (
		<DialogContainer
			title="Manage folders and tags"
			description="Use the pickers to manage folders and tags for the selected files."
			isOpen
			onOpenChange={open => {
				if (!open && !saving) onClose();
			}}
			isSubmitting={saving}
			isConfirmDisabled={disabled || !changes.length}
			confirmText="Save"
			onConfirm={() => void save()}
		>
			<div className="flex flex-col gap-4">
				<LibraryError error={memberships.error} retry={() => void memberships.refetch()} />
				<LibraryError error={mutation.error} />
				{groups.map(({ kind, chips, changes, choices }) => (
					<section key={kind} aria-label={kind === 'folders' ? 'Folders' : 'Tags'} className="space-y-2">
						<h3 className="text-sm font-medium text-highlight">
							{kind === 'folders' ? 'Folders' : 'Tags'}
						</h3>
						{changes.length > 0 && (
							<section
								aria-label={`Pending ${kind} changes`}
								className="max-h-40 space-y-4 overflow-y-auto"
							>
								{changes.map(change => (
									<div key={change.collection.uuid}>
										<div className="flex items-center justify-between gap-2">
											<p className="min-w-0 text-sm text-default" aria-live="polite">
												<span className="tabular-nums">{change.files.length}</span>{' '}
												{change.files.length === 1 ? 'file' : 'files'} will be{' '}
												{change.action === 'add' ? 'added to' : 'removed from'}{' '}
												<strong className="break-words font-medium text-highlight">
													{change.collection.name}
												</strong>
											</p>
											<Button
												variant="unset"
												className="min-h-10 shrink-0 px-2 text-xs text-default underline underline-offset-4 hover:text-highlight"
												aria-label={`Undo change to ${change.collection.name}`}
												isDisabled={disabled}
												onPress={() =>
													setIntents(previous => {
														const next = new Map(previous[kind]);
														next.delete(change.collection.uuid);
														return { ...previous, [kind]: next };
													})
												}
											>
												Undo
											</Button>
										</div>
										<MembershipFilePreviews uuids={change.files} files={selectedFiles} />
									</div>
								))}
							</section>
						)}
						<CollectionInput
							kind={kind}
							selected={chips}
							disabled={disabled}
							loading={memberships.isFetching}
							hideLabel
							onChange={async (uuid, action) => {
								const collection =
									chips.find(item => item.uuid === uuid) ??
									choices.data?.find(item => item.uuid === uuid);
								if (!collection || disabled) return false;
								setIntents(previous => ({
									...previous,
									[kind]: new Map(previous[kind]).set(uuid, { collection, action })
								}));
								return true;
							}}
						/>
					</section>
				))}
			</div>
		</DialogContainer>
	);
}
