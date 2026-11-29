import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { Button } from '@/components/ui/Button';
import { StorageSizeField } from '@/components/ui/StorageSizeField';
import { useAdminMutation } from '@/hooks/useAdminMutation';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireOk } from '@/utils/management';
import { quotaBytes, quotaInput } from '@/utils/storageQuota';
import { useRef, useState } from 'react';
import { Form } from 'react-aria-components';

type Role = { uuid: string; name: string; storageQuota: number };
export function SetRoleQuotaDialog({ role }: { readonly role: Role }) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button variant="filled" onPress={() => setOpen(true)}>
				Edit quota
			</Button>
			{open && <QuotaForm role={role} onClose={() => setOpen(false)} />}
		</>
	);
}
function QuotaForm({ role, onClose }: { readonly role: Role; readonly onClose: () => void }) {
	const [value, setValue] = useState(() => quotaInput(role.storageQuota));
	const mutation = useAdminMutation();
	const form = useRef<HTMLFormElement>(null);
	return (
		<ManagementDialog
			title={`Storage quota: ${role.name}`}
			description="Set the storage allowance for users assigned this role."
			pending={mutation.pending}
			error={mutation.error}
			onClose={onClose}
			onConfirm={() => form.current?.requestSubmit()}
		>
			<Form
				ref={form}
				className="space-y-5"
				onSubmit={event => {
					event.preventDefault();
					void mutation
						.run(async () => {
							requireOk(
								await openAPIClient.PATCH('/api/v1/roles/{uuid}', {
									params: { path: { uuid: role.uuid } },
									body: { storageQuota: quotaBytes(value.amount, value.unit, value.unlimited) }
								})
							);
						}, 'Storage quota updated.')
						.then(ok => {
							if (ok) onClose();
						});
				}}
			>
				<StorageSizeField
					label="Storage"
					value={value}
					onChange={setValue}
					allowUnlimited
					isDisabled={mutation.pending}
				/>
				<p className="text-xs text-muted-foreground">
					1 GB = 1,000 MB. Set 0 to allow no storage through this role.
				</p>
				<button type="submit" hidden />
			</Form>
		</ManagementDialog>
	);
}
