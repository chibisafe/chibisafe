import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Checkbox } from '@/components/ui/Checkbox';
import { useAdminMutation } from '@/hooks/useAdminMutation';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import { requireOk } from '@/utils/management';
import type { components } from '@/utils/openapiSchema';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

export type UserAction = 'roles' | 'purge' | 'ban';
export function UserActionDialog({
	user,
	action,
	onClose
}: {
	readonly user: components['schemas']['UserWithRoles'];
	readonly action: UserAction;
	readonly onClose: () => void;
}) {
	const mutation = useAdminMutation();
	const [selected, setSelected] = useState(user.roles.map(role => role.uuid));
	const roles = useQuery({
		queryKey: ['admin', 'roles'],
		enabled: action === 'roles',
		queryFn: async () => requireSuccess(await openAPIClient.GET('/api/v1/roles'))
	});
	const title =
		action === 'roles'
			? 'Assign roles'
			: action === 'purge'
				? 'Purge user content'
				: user.banned
					? 'Enable user'
					: 'Disable user';
	async function save() {
		const ok = await mutation.run(
			async () => {
				const params = { path: { uuid: user.uuid } };
				if (action === 'roles')
					requireOk(
						await openAPIClient.PUT('/api/v1/users/{uuid}/roles', { params, body: { uuids: selected } })
					);
				else if (action === 'purge')
					requireOk(await openAPIClient.POST('/api/v1/users/{uuid}/purge', { params }));
				else
					requireOk(
						await openAPIClient.PATCH('/api/v1/users/{uuid}', { params, body: { banned: !user.banned } })
					);
			},
			action === 'purge' ? 'User content purged.' : 'User updated.'
		);
		if (ok) onClose();
	}
	return (
		<ManagementDialog
			title={`${title}: ${user.username}`}
			description={
				action === 'roles'
					? 'Choose the permissions and storage quotas this user receives through their roles.'
					: action === 'purge'
						? 'Permanently delete this user’s files, folders, and tags. The account remains. This cannot be undone.'
						: user.banned
							? 'Allow this user to sign in again.'
							: 'Prevent this user from signing in. Their uploaded files remain intact.'
			}
			pending={mutation.pending}
			error={mutation.error}
			onClose={onClose}
			onConfirm={() => void save()}
			confirmText={action === 'roles' ? 'Save roles' : title}
			destructive={action === 'purge' || (action === 'ban' && !user.banned)}
			disabled={action === 'roles' && !roles.data}
		>
			{action === 'roles' && (
				<AccountFeedback
					pending={roles.isPending}
					error={roles.error}
					loadingLabel="Loading roles"
					onRetry={() => void roles.refetch()}
				>
					<div className="space-y-2">
						{roles.data?.results.map(role => (
							<Checkbox
								key={role.uuid}
								className="min-h-11"
								label={role.name}
								isDisabled={mutation.pending}
								isSelected={selected.includes(role.uuid)}
								onChange={checked =>
									setSelected(values =>
										checked ? [...values, role.uuid] : values.filter(value => value !== role.uuid)
									)
								}
							/>
						))}
						{roles.data?.results.length === 0 && (
							<p className="text-sm text-muted-foreground">No roles available.</p>
						)}
					</div>
				</AccountFeedback>
			)}
		</ManagementDialog>
	);
}
