import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '@/components/ui/Table';
import { TextField } from '@/components/ui/TextField';
import { useAdminMutation } from '@/hooks/useAdminMutation';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import { inviteExpiry, inviteStatus, localDateTime, requireOk } from '@/utils/management';
import type { paths } from '@/utils/openapiSchema';
import { useQuery } from '@tanstack/react-query';
import { MailIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Form } from 'react-aria-components';

type Invite = paths['/api/v1/invites']['get']['responses']['200']['content']['application/json']['results'][number];
type InviteAction = { kind: 'edit' | 'revoke'; invite: Invite };
export function InvitesSection() {
	const [action, setAction] = useState<InviteAction | null>(null);
	const query = useQuery({
		queryKey: ['admin', 'invites'],
		queryFn: async () => requireSuccess(await openAPIClient.GET('/api/v1/invites'))
	});
	return (
		<div className="space-y-5">
			<AccountFeedback
				pending={query.isPending}
				error={query.error}
				onRetry={() => void query.refetch()}
				loadingLabel="Loading invites"
				empty={
					query.data?.results.length === 0
						? {
								icon: <MailIcon />,
								title: 'No invites yet',
								description: 'Create an invite to let someone join this instance.'
							}
						: undefined
				}
			>
				<div className="overflow-x-auto">
					<Table aria-label="Invites">
						<TableHeader>
							<TableColumn isRowHeader>Invite</TableColumn>
							<TableColumn>Status</TableColumn>
							<TableColumn>Created by</TableColumn>
							<TableColumn>Redeemed by</TableColumn>
							<TableColumn>Expires</TableColumn>
							<TableColumn>Actions</TableColumn>
						</TableHeader>
						<TableBody items={query.data?.results ?? []}>
							{invite => (
								<TableRow id={invite.uuid}>
									<TableCell>
										<span className="font-mono text-xs">{invite.uuid}</span>
										<p className="mt-1 text-xs text-muted-foreground tabular-nums">
											Created {new Date(invite.createdAt).toLocaleString()}
										</p>
									</TableCell>
									<TableCell>{inviteStatus(invite)}</TableCell>
									<TableCell>{invite.user?.username ?? 'Deleted user'}</TableCell>
									<TableCell>
										{invite.invitee?.username ?? 'Not redeemed'}
										{invite.redeemedAt && (
											<p className="text-xs tabular-nums">
												{new Date(invite.redeemedAt).toLocaleString()}
											</p>
										)}
									</TableCell>
									<TableCell className="tabular-nums">
										{invite.expiresAt ? new Date(invite.expiresAt).toLocaleString() : 'Never'}
									</TableCell>
									<TableCell>
										{!invite.redeemedAt && !invite.revokedAt ? (
											<div className="flex gap-2">
												<Button onPress={() => setAction({ kind: 'edit', invite })}>
													Edit expiry
												</Button>
												<Button
													isDestructive
													variant="discreet"
													onPress={() => setAction({ kind: 'revoke', invite })}
												>
													Revoke
												</Button>
											</div>
										) : (
											<span className="text-xs text-muted-foreground">
												{invite.revokedAt
													? `Revoked ${new Date(invite.revokedAt).toLocaleString()}`
													: 'Used'}
											</span>
										)}
									</TableCell>
								</TableRow>
							)}
						</TableBody>
					</Table>
				</div>
			</AccountFeedback>
			{action && <InviteDialog action={action} onClose={() => setAction(null)} />}
		</div>
	);
}
function InviteDialog({ action, onClose }: { readonly action: InviteAction; readonly onClose: () => void }) {
	const mutation = useAdminMutation();
	const form = useRef<HTMLFormElement>(null);
	const [expiry, setExpiry] = useState(action.kind === 'edit' ? localDateTime(action.invite.expiresAt) : '');
	async function save() {
		const ok = await mutation.run(
			async () => {
				if (action.kind === 'edit')
					requireOk(
						await openAPIClient.PATCH('/api/v1/invites/{uuid}', {
							params: { path: { uuid: action.invite.uuid } },
							body: { expiresAt: inviteExpiry(expiry) }
						})
					);
				else
					requireOk(
						await openAPIClient.DELETE('/api/v1/invites/{uuid}', {
							params: { path: { uuid: action.invite.uuid } }
						})
					);
			},
			action.kind === 'edit' ? 'Invite updated.' : 'Invite revoked.'
		);
		if (ok) onClose();
	}
	return (
		<ManagementDialog
			title={action.kind === 'edit' ? 'Edit invite expiry' : 'Revoke invite?'}
			description={
				action.kind === 'edit'
					? 'Choose an expiry, or leave it blank for no expiry.'
					: 'This link will stop accepting registrations. Its history will remain in the list.'
			}
			pending={mutation.pending}
			error={mutation.error}
			onClose={onClose}
			confirmText={action.kind === 'edit' ? 'Save expiry' : 'Revoke invite'}
			destructive={action.kind === 'revoke'}
			onConfirm={() => (action.kind === 'edit' ? form.current?.requestSubmit() : void save())}
		>
			{action.kind === 'edit' && (
				<Form
					ref={form}
					onSubmit={event => {
						event.preventDefault();
						void save();
					}}
				>
					<TextField
						label="Expires at"
						type="datetime-local"
						value={expiry}
						onChange={setExpiry}
						isDisabled={mutation.pending}
						description="Your local time. Leave blank for no expiry."
					/>
					<button hidden type="submit" />
				</Form>
			)}
		</ManagementDialog>
	);
}
