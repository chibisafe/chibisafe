import { DialogContainer } from '@/components/DialogContainer';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/Menu';
import { TextField } from '@/components/ui/TextField';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { useViewer } from '@/hooks/useViewer';
import type { FileWithFileMetadata } from '@/store/filesMasonry';
import { getModerationTargets } from '@/utils/fileModeration';
import { comparisonLink } from '@/utils/mediaComparison';
import { useState } from 'react';
import { LibraryError } from './LibraryError';
import { ManageMembershipsDialog } from './ManageMembershipsDialog';
import { SelectionBar } from './SelectionBar';

type Action = 'delete' | 'regenerate' | 'quarantine' | 'restore' | 'memberships';
const labels: Record<Action, string> = {
	delete: 'Delete files',
	regenerate: 'Regenerate thumbnails',
	quarantine: 'Quarantine files',
	restore: 'Restore files',
	memberships: 'Manage folders and tags'
};
export function FileActions({
	uuids,
	files,
	onComplete,
	onSelectAll,
	canEdit = true,
	canRegenerate = canEdit,
	canManageMemberships = canEdit
}: {
	uuids: string[];
	files: readonly FileWithFileMetadata[];
	onComplete: () => void;
	onSelectAll: () => void;
	canEdit?: boolean;
	canRegenerate?: boolean;
	canManageMemberships?: boolean;
}) {
	const [action, setAction] = useState<Action | null>(null);
	const [snapshot, setSnapshot] = useState<string[]>([]);
	const [fileSnapshot, setFileSnapshot] = useState<FileWithFileMetadata[]>([]);
	const [reason, setReason] = useState('');
	const mutation = useLibraryMutation();
	const user = useViewer();
	const compare = comparisonLink(uuids, files);
	const moderation = getModerationTargets(uuids, files, Boolean(user?.permissions.canManageFiles));
	const availableActions = (Object.keys(labels) as Action[]).filter(item =>
		item === 'memberships'
			? canManageMemberships
			: item === 'quarantine' || item === 'restore'
				? moderation[item].length > 0
				: item === 'regenerate'
					? canRegenerate
					: canEdit
	);
	const membership = action === 'memberships';
	if (!uuids.length && !action) return null;
	function complete() {
		setAction(null);
		onComplete();
	}
	async function confirm() {
		if (!action || action === 'memberships') return;
		if (action === 'regenerate') {
			void mutation.run({ operation: 'files', action, uuids: snapshot }, { background: true });
			complete();
			return;
		}
		const result = await mutation.run({ operation: 'files', action, uuids: snapshot, reason });
		if (result) complete();
	}
	return (
		<>
			<SelectionBar count={uuids.length} onReset={onComplete} onSelectAll={onSelectAll}>
				{(compare || availableActions.length > 0) && (
					<Menu respectScreen={false}>
						<MenuTrigger variant="filled">Actions</MenuTrigger>
						<MenuContent aria-label="File actions" placement="top end">
							{compare && (
								<MenuItem href={compare} target="_blank" rel="noreferrer noopener external">
									Compare
								</MenuItem>
							)}
							{availableActions.map(item => (
								<MenuItem
									key={item}
									onAction={() => {
										setSnapshot(
											item === 'quarantine' || item === 'restore' ? moderation[item] : [...uuids]
										);
										setFileSnapshot(files.filter(file => uuids.includes(file.uuid)));
										setReason('');
										setAction(item);
									}}
								>
									{item === 'quarantine' || item === 'restore'
										? `${item === 'quarantine' ? 'Quarantine' : 'Restore'} ${moderation[item].length} ${moderation[item].length === 1 ? 'file' : 'files'}`
										: labels[item]}
								</MenuItem>
							))}
						</MenuContent>
					</Menu>
				)}
			</SelectionBar>
			{membership ? (
				<ManageMembershipsDialog
					uuids={snapshot}
					selectedFiles={fileSnapshot}
					onClose={() => setAction(null)}
					onComplete={complete}
				/>
			) : (
				<DialogContainer
					title={action ? labels[action] : ''}
					description={
						action === 'delete'
							? `Permanently delete ${snapshot.length} files from all folders and tags? This cannot be undone.`
							: action === 'regenerate'
								? `Regenerate thumbnails for ${snapshot.length} selected ${snapshot.length === 1 ? 'file' : 'files'}. You can keep browsing while this runs.`
								: `Apply to ${snapshot.length} selected ${snapshot.length === 1 ? 'file' : 'files'}.`
					}
					isOpen={action !== null}
					onOpenChange={open => {
						if (!open && !mutation.pending) setAction(null);
					}}
					isSubmitting={mutation.pending}
					onConfirm={() => void confirm()}
					confirmText={action === 'delete' ? 'Delete permanently' : 'Apply'}
				>
					<div className="flex flex-col gap-3">
						<LibraryError error={mutation.error} />
						{action === 'quarantine' && <TextField label="Reason" value={reason} onChange={setReason} />}
					</div>
				</DialogContainer>
			)}
		</>
	);
}
