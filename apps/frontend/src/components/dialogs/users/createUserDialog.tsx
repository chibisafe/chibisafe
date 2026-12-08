import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { useAdminMutation } from '@/hooks/useAdminMutation';
import { openAPIClient } from '@/lib/openAPIClient';
import { newPasswordDescription, validateRegistration } from '@/utils/account';
import { requireOk } from '@/utils/management';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { Form } from 'react-aria-components';

export function CreateUserDialog() {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button variant="filled" onPress={() => setOpen(true)}>
				<Plus aria-hidden size={16} />
				New user
			</Button>
			{open && <CreateUserForm onClose={() => setOpen(false)} />}
		</>
	);
}
function CreateUserForm({ onClose }: { readonly onClose: () => void }) {
	const mutation = useAdminMutation();
	const form = useRef<HTMLFormElement>(null);
	return (
		<ManagementDialog
			title="Create user"
			description="Create an account, then assign its roles from the user list."
			onClose={onClose}
			onConfirm={() => form.current?.requestSubmit()}
			confirmText="Create user"
			pending={mutation.pending}
			error={mutation.error}
		>
			<Form
				ref={form}
				className="space-y-4"
				onSubmit={event => {
					event.preventDefault();
					const data = new FormData(event.currentTarget);
					void mutation
						.run(async () => {
							const username = String(data.get('username') ?? '').trim();
							const password = String(data.get('password') ?? '');
							const error = validateRegistration(
								username,
								password,
								String(data.get('confirmation') ?? '')
							);
							if (error) throw new Error(error);
							requireOk(await openAPIClient.POST('/api/v1/users', { body: { username, password } }));
						}, 'User created.')
						.then(ok => {
							if (ok) onClose();
						});
				}}
			>
				<TextField
					label="Username"
					name="username"
					autoComplete="off"
					isRequired
					isDisabled={mutation.pending}
				/>
				<TextField
					label="Password"
					name="password"
					type="password"
					autoComplete="new-password"
					description={newPasswordDescription}
					isRequired
					isDisabled={mutation.pending}
				/>
				<TextField
					label="Confirm password"
					name="confirmation"
					type="password"
					autoComplete="new-password"
					isRequired
					isDisabled={mutation.pending}
				/>
				<button type="submit" hidden />
			</Form>
		</ManagementDialog>
	);
}
