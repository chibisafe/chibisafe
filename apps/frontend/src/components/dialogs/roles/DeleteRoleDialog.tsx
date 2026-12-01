import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { Button } from '@/components/ui/Button';
import { useAdminMutation } from '@/hooks/useAdminMutation';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireOk } from '@/utils/management';
import { useState } from 'react';

export function DeleteRoleDialog({ role }: { readonly role: { uuid: string; name: string } }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button
				isDisabled={role.name === 'admin' || role.name === 'user'}
				isDestructive
				variant="discreet"
				onPress={() => setOpen(true)}
			>
				Delete
			</Button>
			{open && <DeleteRole role={role} onClose={() => setOpen(false)} />}
		</>
	);
}
function DeleteRole({
	role,
	onClose
}: { readonly role: { uuid: string; name: string }; readonly onClose: () => void }) {
	const mutation = useAdminMutation();
	return (
		<ManagementDialog
			title={`Delete role: ${role.name}`}
			description="Remove this role from every assigned user. Their permissions and storage quotas may change. This cannot be undone."
			pending={mutation.pending}
			error={mutation.error}
			onClose={onClose}
			confirmText="Delete role"
			destructive
			onConfirm={() =>
				void mutation
					.run(async () => {
						requireOk(
							await openAPIClient.DELETE('/api/v1/roles/{uuid}', {
								params: { path: { uuid: role.uuid } }
							})
						);
					}, 'Role deleted.')
					.then(ok => {
						if (ok) onClose();
					})
			}
		/>
	);
}
