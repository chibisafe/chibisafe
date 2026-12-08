import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { accountError, newPasswordDescription } from '@/utils/account';
import { changePassword } from '@/utils/password';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Form } from 'react-aria-components';
import { toast } from 'sonner';

export function PasswordSettings() {
	const client = useQueryClient();
	const busy = useRef(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [saved, setSaved] = useState(false);
	return (
		<Form
			className="max-w-md space-y-5"
			onSubmit={async event => {
				event.preventDefault();
				if (busy.current) return;
				const form = event.currentTarget;
				const values = new FormData(form);
				busy.current = true;
				setPending(true);
				setError(null);
				setSaved(false);
				try {
					await changePassword({
						oldPassword: String(values.get('oldPassword') ?? ''),
						newPassword: String(values.get('newPassword') ?? ''),
						confirmation: String(values.get('confirmation') ?? '')
					});
					form.reset();
					setSaved(true);
					toast.success('Password updated.');
					const refreshed = await Promise.allSettled([
						client.invalidateQueries({ queryKey: ['account'] }),
						client.invalidateQueries({ queryKey: ['library', 'me'] })
					]);
					if (refreshed.some(result => result.status === 'rejected'))
						toast.warning('Password updated, but account details could not refresh. Reload to see them.');
				} catch (error) {
					setError(accountError(error));
				} finally {
					busy.current = false;
					setPending(false);
				}
			}}
		>
			<TextField
				label="Current password"
				name="oldPassword"
				type="password"
				autoComplete="current-password"
				onChange={() => setSaved(false)}
				isRevealable
				isRequired
				isDisabled={pending}
			/>
			<TextField
				label="New password"
				name="newPassword"
				type="password"
				autoComplete="new-password"
				description={newPasswordDescription}
				onChange={() => setSaved(false)}
				isRevealable
				isRequired
				isDisabled={pending}
			/>
			<TextField
				label="Confirm new password"
				name="confirmation"
				type="password"
				autoComplete="new-password"
				onChange={() => setSaved(false)}
				isRevealable
				isRequired
				isDisabled={pending}
			/>
			{error && (
				<p role="alert" className="text-pretty text-sm text-base-sunset-400">
					{error}
				</p>
			)}
			{saved && <output className="block text-sm text-accent">Your password has been updated.</output>}
			<Button type="submit" variant="filled" isDisabled={pending}>
				{pending ? 'Updating password…' : 'Update password'}
			</Button>
		</Form>
	);
}
