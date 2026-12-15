import type { CollectionChoice } from '@/hooks/useCollectionChoices';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { useViewer } from '@/hooks/useViewer';
import { CollectionInput } from './CollectionInput';
import { LibraryError } from './LibraryError';

export function FileMemberships({
	uuid,
	folders,
	tags,
	canEdit,
	loading = false
}: {
	uuid: string;
	folders: CollectionChoice[];
	tags: CollectionChoice[];
	canEdit: boolean;
	loading?: boolean;
}) {
	const mutation = useLibraryMutation();
	const user = useViewer();
	if (!canEdit && !folders.length && !tags.length) return null;
	if (!canEdit)
		return (
			<div className="space-y-4">
				{[
					{ label: 'Folders', items: folders },
					{ label: 'Tags', items: tags }
				]
					.filter(group => group.items.length)
					.map(group => (
						<div key={group.label}>
							<p className="mb-2 text-sm text-muted-foreground">{group.label}</p>
							<ul className="flex flex-wrap gap-1.5">
								{group.items.map(item => (
									<li
										key={item.uuid}
										className="max-w-full break-words rounded-md bg-background px-2.5 py-1 text-xs text-highlight"
									>
										{item.name}
									</li>
								))}
							</ul>
						</div>
					))}
			</div>
		);
	return (
		<div className="flex flex-col gap-5 border-b border-divider/30 pb-6">
			{(['folders', 'tags'] as const).map(kind => (
				<CollectionInput
					key={kind}
					kind={kind}
					onCreate={
						kind === 'tags' && user?.permissions.canCreateTags
							? name => mutation.run({ operation: 'tag-create-and-attach', uuid, name })
							: undefined
					}
					selected={kind === 'folders' ? folders : tags}
					disabled={!canEdit || mutation.pending || loading}
					loading={loading}
					onChange={async ({ uuid: target }, action) =>
						mutation.run({
							operation: 'membership',
							kind,
							action,
							targets: [target],
							files: [uuid]
						})
					}
				/>
			))}
			<LibraryError error={mutation.error} />
		</div>
	);
}
