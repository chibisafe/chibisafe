import { DialogContainer } from '@/components/DialogContainer';
import { Button } from '@/components/ui/Button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/Menu';
import { TextField } from '@/components/ui/TextField';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { EntityPicker } from './EntityPicker';
import { LibraryError } from './LibraryError';

export function CollectionActions({
	kind,
	uuid,
	name,
	canManage = true,
	canAdd = true,
	canRemove = true,
	compact = false
}: {
	kind: 'folders' | 'tags';
	uuid: string;
	name: string;
	canManage?: boolean;
	canAdd?: boolean;
	canRemove?: boolean;
	compact?: boolean;
}) {
	const [action, setAction] = useState<'add' | 'remove' | 'rename' | 'delete' | 'purge' | null>(null);
	const [files, setFiles] = useState<string[]>([]);
	const [newName, setNewName] = useState(name);
	const mutation = useLibraryMutation();
	const navigate = useNavigate();
	const membership = action === 'add' || action === 'remove';
	async function confirm() {
		const ok = membership
			? await mutation.run({ operation: 'membership', kind, action, targets: [uuid], files })
			: action === 'rename'
				? await mutation.run({ operation: 'tag-rename', uuid, name: newName })
				: action === 'purge'
					? await mutation.run({ operation: 'folder-purge', uuid })
					: await mutation.run({ operation: 'collection-delete', kind, uuids: [uuid] });
		if (ok) {
			setAction(null);
			if (action === 'delete' || action === 'purge') await navigate({ href: `/${kind}` });
		}
	}
	return (
		<div className="flex flex-wrap gap-2">
			{compact ? (
				<Menu>
					<MenuTrigger>Folder actions</MenuTrigger>
					<MenuContent aria-label="Folder actions">
						{canAdd && (
							<MenuItem
								onAction={() => {
									setFiles([]);
									setAction('add');
								}}
							>
								Add existing files
							</MenuItem>
						)}
						{canManage && canRemove && (
							<MenuItem
								onAction={() => {
									setFiles([]);
									setAction('remove');
								}}
							>
								Remove files
							</MenuItem>
						)}
						{canManage && <MenuItem onAction={() => setAction('delete')}>Delete folder</MenuItem>}
						{canManage && <MenuItem onAction={() => setAction('purge')}>Delete folder and files</MenuItem>}
					</MenuContent>
				</Menu>
			) : (
				<>
					{canAdd && (
						<Button
							onPress={() => {
								setFiles([]);
								setAction('add');
							}}
						>
							Add existing files
						</Button>
					)}
					{canManage && (
						<>
							{canRemove && (
								<Button
									onPress={() => {
										setFiles([]);
										setAction('remove');
									}}
								>
									Remove files
								</Button>
							)}
							{kind === 'tags' && (
								<Button
									onPress={() => {
										setNewName(name);
										setAction('rename');
									}}
								>
									Rename tag
								</Button>
							)}
							<Button onPress={() => setAction('delete')}>
								Delete {kind === 'folders' ? 'folder' : 'tag'}
							</Button>
							{kind === 'folders' && (
								<Button onPress={() => setAction('purge')}>Delete folder and files</Button>
							)}
						</>
					)}
				</>
			)}
			<DialogContainer
				title={`${action === 'purge' ? 'Delete folder and files' : action === 'add' ? 'Add existing files' : action === 'remove' ? 'Remove files' : action === 'rename' ? 'Rename tag' : 'Delete collection'}: ${name}`}
				description={
					action === 'purge'
						? 'Permanently deletes this folder and files you own inside it, including their memberships in other folders and tags. Files owned by collaborators are retained. This cannot be undone.'
						: action === 'delete'
							? 'Delete this collection. The files themselves remain in uploads.'
							: action === 'remove'
								? 'Remove the selected files from this collection only. The files themselves remain in uploads.'
								: undefined
				}
				isOpen={action !== null}
				onOpenChange={open => {
					if (!open && !mutation.pending) setAction(null);
				}}
				isSubmitting={mutation.pending}
				isConfirmDisabled={(membership && !files.length) || (action === 'rename' && !newName.trim())}
				onConfirm={() => void confirm()}
				confirmText={action === 'delete' || action === 'purge' ? 'Delete' : 'Save'}
			>
				<LibraryError error={mutation.error} />
				{membership && (
					<EntityPicker
						kind="files"
						collection={action === 'remove' ? { kind, uuid } : undefined}
						selected={files}
						onChange={setFiles}
					/>
				)}
				{action === 'rename' && <TextField label="Name" value={newName} onChange={setNewName} />}
			</DialogContainer>
		</div>
	);
}
