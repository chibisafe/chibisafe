import { Link } from '@/components/Link';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/TextField';
import { openAPIClient } from '@/lib/openAPIClient';
import { accountError, requireSuccess } from '@/utils/account';
import { requireOk } from '@/utils/management';
import { registrationOptionsSchema } from '@/utils/passkeys';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { useQuery } from '@tanstack/react-query';
import { FingerprintIcon } from 'lucide-react';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { toast } from 'sonner';
import * as v from 'valibot';

export function PasskeySettings() {
	const [name, setName] = useState('');
	const [editing, setEditing] = useState<string | null>(null);
	const [newName, setNewName] = useState('');
	const [deleting, setDeleting] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const query = useQuery({
		queryKey: ['account', 'passkeys'],
		queryFn: async () => requireSuccess(await openAPIClient.GET('/api/v1/auth/passkey/credentials')),
		gcTime: 0
	});
	async function mutate(action: () => Promise<void>, message: string) {
		setPending(true);
		setError(null);
		try {
			await action();
			toast.success(message);
			await query.refetch();
		} catch (error) {
			setError(accountError(error));
		} finally {
			setPending(false);
		}
	}
	return (
		<div className="space-y-5">
			<p className="text-sm text-muted-foreground">
				Changes require a recent sign-in.{' '}
				<Link href="/auth/login" className="text-accent underline">
					Sign in again
				</Link>{' '}
				if your session is more than 10 minutes old.
			</p>
			<Form
				className="flex flex-wrap items-end gap-3"
				onSubmit={event => {
					event.preventDefault();
					void mutate(async () => {
						if (!window.isSecureContext || !browserSupportsWebAuthn())
							throw new Error('Passkeys require a supported browser on HTTPS or localhost.');
						const data = requireSuccess(await openAPIClient.POST('/api/v1/auth/passkey/register-options'));
						const options = v.safeParse(registrationOptionsSchema, data.options);
						if (!options.success) throw new Error('The server returned invalid passkey options.');
						const credential = await startRegistration({ optionsJSON: options.output });
						requireSuccess(
							await openAPIClient.POST('/api/v1/auth/passkey/register-verify', {
								body: { credential, name: name.trim() || undefined }
							})
						);
						setName('');
					}, 'Passkey added.');
				}}
			>
				<TextField
					className="min-w-40 flex-1"
					label="Passkey name"
					placeholder="Phone, laptop, security key…"
					value={name}
					onChange={setName}
					maxLength={100}
					isDisabled={pending}
				/>
				<Button type="submit" variant="filled" isDisabled={pending}>
					{pending ? 'Please wait…' : 'Add passkey'}
				</Button>
			</Form>
			{error && (
				<p role="alert" className="text-sm text-base-sunset-400">
					{error}
				</p>
			)}
			<AccountFeedback
				error={query.error}
				pending={query.isPending}
				onRetry={() => void query.refetch()}
				loadingLabel="Loading passkeys"
				empty={
					query.data?.length === 0
						? {
								icon: <FingerprintIcon strokeWidth={1.5} />,
								title: 'No passkeys yet',
								description: 'Add one to sign in with your device or a security key.'
							}
						: undefined
				}
			>
				<ul className="divide-y divide-white/7">
					{query.data?.map(item => (
						<li key={item.uuid} className="space-y-3 py-4">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<div className="min-w-0">
									<h3 className="break-words font-medium text-highlight">
										{item.name || 'Unnamed passkey'}
									</h3>
									<p className="mt-1 text-xs text-muted-foreground">
										{item.deviceType === 'multiDevice' ? 'Synced passkey' : 'Device passkey'} ·
										Added {new Date(item.createdAt).toLocaleDateString()}
									</p>
								</div>
								<div className="flex gap-2">
									<Button
										isDisabled={pending}
										onPress={() => {
											setEditing(item.uuid);
											setNewName(item.name ?? '');
											setDeleting(null);
										}}
									>
										Rename
									</Button>
									<Button
										isDisabled={pending}
										onPress={() => {
											setDeleting(item.uuid);
											setEditing(null);
										}}
									>
										Remove
									</Button>
								</div>
							</div>
							{editing === item.uuid && (
								<Form
									className="flex flex-wrap items-end gap-2"
									onSubmit={event => {
										event.preventDefault();
										void mutate(async () => {
											requireOk(
												await openAPIClient.PATCH('/api/v1/auth/passkey/credentials/{uuid}', {
													params: { path: { uuid: item.uuid } },
													body: { name: newName.trim() }
												})
											);
											setEditing(null);
										}, 'Passkey renamed.');
									}}
								>
									<TextField
										label="Name"
										className="min-w-40 flex-1"
										value={newName}
										onChange={setNewName}
										isRequired
										maxLength={100}
										isDisabled={pending}
									/>
									<Button type="submit" isDisabled={pending}>
										Save
									</Button>
									<Button isDisabled={pending} onPress={() => setEditing(null)}>
										Cancel
									</Button>
								</Form>
							)}
							{deleting === item.uuid && (
								<div className="rounded-md bg-background p-4 space-y-3">
									<p className="text-sm">
										Remove this passkey? You can still sign in with your password or another
										passkey.
									</p>
									<div className="flex gap-2">
										<Button
											isDisabled={pending}
											onPress={() =>
												void mutate(async () => {
													const result = await openAPIClient.DELETE(
														'/api/v1/auth/passkey/credentials/{uuid}',
														{ params: { path: { uuid: item.uuid } } }
													);
													if (!result.response.ok)
														throw new Error(accountError(result.error));
													setDeleting(null);
												}, 'Passkey removed.')
											}
										>
											Remove passkey
										</Button>
										<Button isDisabled={pending} onPress={() => setDeleting(null)}>
											Cancel
										</Button>
									</div>
								</div>
							)}
						</li>
					))}
				</ul>
			</AccountFeedback>
		</div>
	);
}
