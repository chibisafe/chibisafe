import { DialogContainer } from '@/components/DialogContainer';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { DownloadLink } from '@/components/ui/DownloadLink';
import { Form } from '@/components/ui/Form';
import { TextField } from '@/components/ui/TextField';
import { useLibraryMutation } from '@/hooks/useLibrary';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { copyText } from '@/utils/clipboard';
import { collaboratorInputError } from '@/utils/folderCollaboration';
import type { components } from '@/utils/openapiSchema';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';
import { toast } from 'sonner';
import { LibraryError } from './LibraryError';

export function FolderManagement({ uuid, isOwner }: { uuid: string; isOwner: boolean }) {
	const [open, setOpen] = useState(false);
	const [expiresAt, setExpiresAt] = useState('');
	const [username, setUsername] = useState('');
	const [allowZipDownload, setAllowZipDownload] = useState(false);
	const settings = useQuery({
		queryKey: ['library', 'zip-settings'],
		queryFn: async () => {
			const { data, error } = await openAPIClient.GET('/api/v1/settings');
			if (error || !data) throw new Error(error?.message ?? 'Unable to load ZIP settings.');
			return data;
		}
	});
	const canConfigureZip = Boolean(
		settings.data &&
			'zippingEnabled' in settings.data &&
			settings.data.zippingEnabled.value &&
			'publicZipDownloadsEnabled' in settings.data &&
			settings.data.publicZipDownloadsEnabled.value
	);
	const zipDisabled = settings.data && 'zippingEnabled' in settings.data && !settings.data.zippingEnabled.value;
	const [editing, setEditing] = useState<components['schemas']['FolderShare'] | null>(null);
	const [removing, setRemoving] = useState<{ kind: 'share' | 'collaborator'; uuid: string; name?: string } | null>(
		null
	);
	const mutation = useLibraryMutation();
	const user = useViewer();
	const shares = useQuery({
		queryKey: ['library', 'shares', uuid],
		enabled: open && isOwner,
		queryFn: async () => {
			const { data, error } = await openAPIClient.GET('/api/v1/folders/{uuid}/share', {
				params: { path: { uuid } }
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load share links.');
			return data;
		}
	});
	const collaborators = useQuery({
		queryKey: ['library', 'collaborators', uuid],
		enabled: open && isOwner,
		queryFn: async () => {
			const { data, error } = await openAPIClient.GET('/api/v1/folders/{uuid}/collaborators', {
				params: { path: { uuid } }
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load collaborators.');
			return data;
		}
	});
	const usernameError = collaboratorInputError(username, user?.username, collaborators.data ?? []);
	const canAddCollaborator = Boolean(
		username.trim() && !usernameError && !mutation.pending && collaborators.isSuccess && user
	);
	async function addCollaborator() {
		if (!canAddCollaborator) return;
		const ok = await mutation.run({ operation: 'collaborator', action: 'add', uuid, username: username.trim() });
		if (ok) setUsername('');
	}
	return (
		<div className="flex flex-wrap gap-2">
			{!zipDisabled && <DownloadLink href={`/api/v1/folders/${encodeURIComponent(uuid)}/zip`} />}
			{isOwner ? (
				<Button onPress={() => setOpen(true)}>Sharing and collaborators</Button>
			) : (
				user && (
					<Button onPress={() => setRemoving({ kind: 'collaborator', uuid: user.uuid })}>Leave folder</Button>
				)
			)}
			<DialogContainer
				title="Sharing and collaborators"
				isOpen={open}
				onOpenChange={next => {
					if (!mutation.pending) setOpen(next);
				}}
				hasConfirmButton={false}
				cancelText="Close"
			>
				<Tabs className="flex flex-col gap-5">
					<TabList aria-label="Folder access" className="flex gap-5 border-b border-divider/30">
						{[
							['links', 'Share links'],
							['collaborators', 'Collaborators']
						].map(([id, label]) => (
							<Tab
								key={id}
								id={id}
								className="min-h-11 cursor-pointer border-b-2 border-transparent py-3 text-sm outline-offset-4 selected:border-accent selected:text-highlight"
							>
								{label}
							</Tab>
						))}
					</TabList>
					<LibraryError error={mutation.error} />
					<TabPanel id="links" className="flex flex-col gap-4">
						<p className="text-sm text-default">Anyone with a link can view this folder.</p>
						<LibraryError error={shares.error} retry={() => void shares.refetch()} />
						{shares.isPending && <output>Loading links…</output>}
						{shares.data?.length === 0 && <p>No share links.</p>}
						{shares.data?.map(share => (
							<div
								key={share.uuid}
								className="flex flex-wrap items-center gap-2 border-b border-divider/30 pb-4 text-sm"
							>
								<a
									className="min-w-0 grow break-all text-highlight underline"
									href={`/share/${share.identifier}`}
									target="_blank"
									rel="noreferrer"
								>
									{share.identifier}
								</a>
								<span className="w-full text-xs text-default">
									{share.expiresAt
										? `Expires ${new Date(share.expiresAt).toLocaleString()}`
										: 'Never expires'}
								</span>
								<Button
									onPress={() => {
										void copyText(`${window.location.origin}/share/${share.identifier}`).then(
											() => toast.success('Link copied.'),
											error =>
												toast.error(
													error instanceof Error ? error.message : 'Could not copy link.'
												)
										);
									}}
								>
									Copy
								</Button>
								<Button
									isDisabled={mutation.pending}
									onPress={() => {
										setEditing(share);
										setAllowZipDownload(share.allowZipDownload);
										setExpiresAt(share.expiresAt ? localDateTime(share.expiresAt) : '');
									}}
								>
									Edit link
								</Button>
								<Button
									isDisabled={mutation.pending}
									isDestructive
									onPress={() => setRemoving({ kind: 'share', uuid: share.uuid })}
								>
									Revoke
								</Button>
							</div>
						))}
						{(editing || user?.permissions.canCreateFolderLinks) && (
							<>
								<h3 className="text-sm font-medium text-highlight">
									{editing ? 'Edit link' : 'New link'}
								</h3>
								<TextField
									label="Expires at"
									type="datetime-local"
									className="[color-scheme:dark]"
									description="Your local time. Leave blank for a link that never expires."
									value={expiresAt}
									onChange={setExpiresAt}
								/>
								{canConfigureZip && (
									<Checkbox
										isSelected={allowZipDownload}
										onChange={setAllowZipDownload}
										description="Let anyone with this link download the folder as a ZIP."
									>
										Allow ZIP download
									</Checkbox>
								)}
								<LibraryError error={settings.error} retry={() => void settings.refetch()} />
								{!settings.isPending && !settings.error && !canConfigureZip && (
									<p className="text-xs text-default">
										Public ZIP downloads are not enabled for this instance.
									</p>
								)}
								{(editing || user?.permissions.canCreateFolderLinks) && (
									<Button
										isDisabled={
											mutation.pending ||
											Boolean(expiresAt && Number.isNaN(Date.parse(expiresAt)))
										}
										onPress={() =>
											void mutation
												.run({
													operation: 'share',
													action: editing ? 'edit' : 'create',
													uuid,
													shareUuid: editing?.uuid,
													expiresAt,
													allowZipDownload: canConfigureZip ? allowZipDownload : undefined
												})
												.then(ok => {
													if (ok) {
														setEditing(null);
														setAllowZipDownload(false);
														setExpiresAt('');
													}
												})
										}
									>
										{editing ? 'Save link' : 'Create share link'}
									</Button>
								)}
								{editing && (
									<Button
										isDisabled={mutation.pending}
										onPress={() => {
											setEditing(null);
											setAllowZipDownload(false);
											setExpiresAt('');
										}}
									>
										Cancel editing
									</Button>
								)}
							</>
						)}
					</TabPanel>
					<TabPanel id="collaborators" className="flex flex-col gap-4">
						<p className="text-sm text-default">
							Collaborators can view this folder and add their own files. Access starts immediately. Only
							you can manage collaborators and share links.
						</p>
						<LibraryError error={collaborators.error} retry={() => void collaborators.refetch()} />
						{collaborators.isPending && <output>Loading collaborators…</output>}
						{user && (
							<div className="flex items-center justify-between gap-3 border-b border-divider/30 pb-3">
								<span className="min-w-0 truncate text-sm text-highlight">{user.username} (you)</span>
								<span className="text-xs text-default">Owner</span>
							</div>
						)}
						{collaborators.data?.length === 0 && (
							<p className="text-sm text-default">
								Only you have account access. Add someone by username below.
							</p>
						)}
						{collaborators.data?.map((collaborator, index) => (
							<div
								className="flex items-center justify-between gap-3 border-b border-divider/30 pb-3"
								key={collaborator.user?.uuid ?? index}
							>
								<div className="min-w-0">
									<p className="truncate text-sm text-highlight">
										{collaborator.user?.username ?? 'Deleted user'}
									</p>
									<p className="text-xs text-default">
										Added {new Date(collaborator.createdAt).toLocaleDateString()}
									</p>
								</div>
								{collaborator.user && collaborator.user.uuid !== user?.uuid && (
									<Button
										variant="discreet"
										isDisabled={mutation.pending}
										aria-label={`Remove ${collaborator.user.username}`}
										onPress={() =>
											setRemoving({
												kind: 'collaborator',
												uuid: collaborator.user!.uuid,
												name: collaborator.user!.username
											})
										}
									>
										Remove
									</Button>
								)}
							</div>
						))}
						<Form
							className="flex flex-col gap-3"
							onSubmit={event => {
								event.preventDefault();
								void addCollaborator();
							}}
						>
							<TextField
								label="Username"
								description={usernameError ?? 'Enter their account username.'}
								autoComplete="off"
								value={username}
								onChange={setUsername}
								isDisabled={mutation.pending}
								inputProps={{ autoCapitalize: 'none', spellCheck: false }}
							/>
							<Button type="submit" isDisabled={!canAddCollaborator}>
								{mutation.pending ? 'Adding…' : 'Add collaborator'}
							</Button>
						</Form>
					</TabPanel>
				</Tabs>
			</DialogContainer>
			<DialogContainer
				title={
					removing?.kind === 'share'
						? 'Revoke share link?'
						: !isOwner
							? 'Leave folder?'
							: `Remove ${removing?.name ?? 'collaborator'}?`
				}
				description={
					removing?.kind === 'share'
						? 'Anyone using this link will lose access.'
						: !isOwner
							? 'You will lose access to this folder. Your files stay in the folder and remain in your uploads.'
							: 'Their account access will be removed. Files already in the folder are kept. Public share links remain active.'
				}
				isOpen={removing !== null}
				onOpenChange={open => {
					if (!open && !mutation.pending) setRemoving(null);
				}}
				isSubmitting={mutation.pending}
				onConfirm={() => {
					if (removing)
						void mutation
							.run(
								removing.kind === 'share'
									? { operation: 'share', action: 'delete', uuid, shareUuid: removing.uuid }
									: { operation: 'collaborator', action: 'remove', uuid, userUuid: removing.uuid }
							)
							.then(ok => {
								if (ok) {
									setRemoving(null);
									if (!isOwner) window.location.assign('/folders');
								}
							});
				}}
				confirmText={
					removing?.kind === 'share' ? 'Revoke link' : isOwner ? 'Remove collaborator' : 'Leave folder'
				}
			>
				<LibraryError error={mutation.error} />
			</DialogContainer>
		</div>
	);
}

function localDateTime(value: string) {
	const date = new Date(value);
	return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
