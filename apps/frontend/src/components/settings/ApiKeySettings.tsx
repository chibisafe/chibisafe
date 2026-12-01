import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { Checkbox, CheckboxGroup } from '@/components/ui/Checkbox';
import { Select, SelectLabel, SelectList, SelectOption, SelectTrigger } from '@/components/ui/Select';
import { TextField } from '@/components/ui/TextField';
import { openAPIClient } from '@/lib/openAPIClient';
import { accountError, accountPermissions, expiryMilliseconds, requireSuccess } from '@/utils/account';
import type { components } from '@/utils/openapiSchema';
import { useQuery } from '@tanstack/react-query';
import { KeyRoundIcon } from 'lucide-react';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { toast } from 'sonner';

type ApiKey = components['schemas']['ApiKey'];
type Scope = ApiKey['scope'];
const pageSize = 10;
const permissionIds = Object.keys(accountPermissions).filter(
	(permission): permission is Scope[number] => permission in accountPermissions
);
const expirationOptions = [
	{ id: '1', label: '1 day from now' },
	{ id: '7', label: '7 days from now' },
	{ id: '30', label: '30 days from now' },
	{ id: '90', label: '90 days from now' },
	{ id: '365', label: '1 year from now' },
	{ id: '', label: 'Never' }
];

export function ApiKeySettings({ onSecretChange }: { readonly onSecretChange?: (visible: boolean) => void }) {
	const [offset, setOffset] = useState(0);
	const [editing, setEditing] = useState<ApiKey | 'new' | null>(null);
	const [deleting, setDeleting] = useState<string | null>(null);
	const [secret, setSecret] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const query = useQuery({
		queryKey: ['account', 'api-keys', offset],
		queryFn: async () =>
			requireSuccess(
				await openAPIClient.GET('/api/v1/users/me/api-keys', {
					params: { query: { limit: pageSize, offset } }
				})
			),
		gcTime: 0
	});

	async function remove(id: string) {
		setPending(true);
		setError(null);
		try {
			const result = await openAPIClient.DELETE('/api/v1/users/me/api-keys/{keyId}', {
				params: { path: { keyId: id } }
			});
			if (!result.response.ok) throw new Error(accountError(result.error));
			setDeleting(null);
			if (query.data?.results.length === 1 && offset > 0) setOffset(offset - pageSize);
			else await query.refetch();
			toast.success('API key deleted.');
		} catch (error) {
			setError(accountError(error));
		} finally {
			setPending(false);
		}
	}

	if (secret)
		return (
			<section className="space-y-5">
				<div>
					<h3 className="font-medium text-highlight">Save your API key</h3>
					<p className="mt-2 text-sm text-muted-foreground">
						This key is shown only once. Store it somewhere safe before continuing.
					</p>
				</div>
				<TextField label="API key" value={secret} isReadOnly inputProps={{ spellCheck: false }} />
				<div className="flex flex-wrap gap-2">
					<Button
						variant="filled"
						onPress={async () => {
							try {
								await navigator.clipboard.writeText(secret);
								toast.success('API key copied.');
							} catch {
								toast.error('Could not copy. Select the key and copy it manually.');
							}
						}}
					>
						Copy key
					</Button>
					<Button
						onPress={() => {
							setSecret(null);
							onSecretChange?.(false);
						}}
					>
						I’ve saved my key
					</Button>
				</div>
			</section>
		);

	if (editing)
		return (
			<ApiKeyEditor
				key={editing === 'new' ? 'new' : editing.id}
				apiKey={editing === 'new' ? null : editing}
				onPendingChange={onSecretChange}
				onCancel={() => setEditing(null)}
				onSaved={async value => {
					setEditing(null);
					if (value) {
						setSecret(value);
						onSecretChange?.(true);
					}
					await query.refetch();
				}}
			/>
		);

	return (
		<div className="space-y-5">
			<Button
				variant="filled"
				onPress={() => {
					setError(null);
					setEditing('new');
				}}
			>
				Create API key
			</Button>
			{error && (
				<p role="alert" className="text-sm text-base-sunset-400">
					{error}
				</p>
			)}
			<AccountFeedback
				error={query.error}
				pending={query.isPending}
				onRetry={() => void query.refetch()}
				loadingLabel="Loading API keys"
				empty={
					query.data?.results.length === 0
						? {
								icon: <KeyRoundIcon strokeWidth={1.5} />,
								title: 'No API keys yet',
								description: 'Create one to connect an app or upload tool.'
							}
						: undefined
				}
			>
				<ul className="divide-y divide-white/7">
					{query.data?.results.map(item => (
						<li key={item.id} className="space-y-3 py-4">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<div className="min-w-0">
									<h3 className="break-words font-medium text-highlight">
										{item.name || 'Unnamed key'}
									</h3>
									<p className="mt-1 text-xs text-muted-foreground tabular-nums">
										{item.start ? `${item.start}…` : 'Hidden'} ·{' '}
										{item.enabled ? 'Enabled' : 'Disabled'} ·{' '}
										{item.expiresAt
											? `Expires ${new Date(item.expiresAt).toLocaleDateString()}`
											: 'Never expires'}
									</p>
									<p className="mt-1 text-xs text-muted-foreground">
										{item.inheritsPermissions
											? 'Follows account permissions'
											: `${item.scope.length} permissions`}
									</p>
								</div>
								<div className="flex gap-2">
									<Button isDisabled={pending} onPress={() => setEditing(item)}>
										Edit
									</Button>
									<Button
										isDisabled={pending}
										onPress={() => {
											setError(null);
											setDeleting(item.id);
										}}
									>
										Delete
									</Button>
								</div>
							</div>
							{deleting === item.id && (
								<div className="rounded-md bg-background p-4 space-y-3">
									<p className="text-sm">
										Delete this key? Apps using it will lose access immediately.
									</p>
									<div className="flex gap-2">
										<Button isDisabled={pending} onPress={() => void remove(item.id)}>
											{pending ? 'Deleting…' : 'Delete key'}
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
				{(offset > 0 || (query.data?.count ?? 0) > pageSize) && (
					<div className="flex items-center justify-between gap-3">
						<Button
							isDisabled={offset === 0 || pending}
							onPress={() => setOffset(Math.max(0, offset - pageSize))}
						>
							Previous
						</Button>
						<span className="text-sm tabular-nums">Page {offset / pageSize + 1}</span>
						<Button
							isDisabled={offset + pageSize >= (query.data?.count ?? 0) || pending}
							onPress={() => setOffset(offset + pageSize)}
						>
							Next
						</Button>
					</div>
				)}
			</AccountFeedback>
		</div>
	);
}

function ApiKeyEditor({
	apiKey,
	onCancel,
	onSaved,
	onPendingChange
}: {
	readonly apiKey: ApiKey | null;
	readonly onPendingChange?: (pending: boolean) => void;
	readonly onCancel: () => void;
	readonly onSaved: (secret?: string) => Promise<void>;
}) {
	const [name, setName] = useState(apiKey?.name ?? '');
	const [enabled, setEnabled] = useState(apiKey?.enabled ?? true);
	const [scope, setScope] = useState<Scope>(
		apiKey?.inheritsPermissions ? permissionIds : (apiKey?.scope ?? ['canUploadFiles'])
	);
	const [expiry, setExpiry] = useState(apiKey ? 'unchanged' : '30');
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	return (
		<Form
			className="space-y-5"
			onSubmit={async event => {
				event.preventDefault();
				setPending(true);
				setError(null);
				onPendingChange?.(true);
				try {
					const body = {
						name: name.trim(),
						scope,
						...(expiry !== 'unchanged' ? { expiresIn: expiryMilliseconds(expiry) } : {})
					};
					if (apiKey) {
						requireSuccess(
							await openAPIClient.PATCH('/api/v1/users/me/api-keys/{keyId}', {
								params: { path: { keyId: apiKey.id } },
								body: { ...body, enabled }
							})
						);
						toast.success('API key updated.');
						onPendingChange?.(false);
						await onSaved();
					} else {
						const created = requireSuccess(await openAPIClient.POST('/api/v1/users/me/api-keys', { body }));
						await onSaved(created.key);
					}
				} catch (error) {
					setError(accountError(error));
					onPendingChange?.(false);
				} finally {
					setPending(false);
				}
			}}
		>
			<h3 className="font-medium text-highlight">{apiKey ? 'Edit API key' : 'Create API key'}</h3>
			<TextField
				label="Name"
				value={name}
				onChange={setName}
				maxLength={100}
				isRequired
				isDisabled={pending}
				autoComplete="off"
			/>
			{apiKey && <Checkbox label="Enabled" isSelected={enabled} onChange={setEnabled} isDisabled={pending} />}
			<Select
				label="Expiration"
				selectedKey={expiry}
				onSelectionChange={key => {
					if (key !== null) setExpiry(String(key));
				}}
				isDisabled={pending}
			>
				<SelectTrigger />
				<SelectList>
					{apiKey && (
						<SelectOption id="unchanged" textValue="Keep current expiration">
							<SelectLabel>Keep current expiration</SelectLabel>
						</SelectOption>
					)}
					{expirationOptions.map(option => (
						<SelectOption key={option.id} id={option.id} textValue={option.label}>
							<SelectLabel>{option.label}</SelectLabel>
						</SelectOption>
					))}
				</SelectList>
			</Select>
			<div className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h4 className="text-sm font-medium text-highlight">Permissions</h4>
					<Button
						type="button"
						variant="discreet"
						isDisabled={pending}
						onPress={() => setScope(scope.length === permissionIds.length ? [] : [...permissionIds])}
					>
						{scope.length === permissionIds.length ? 'Clear all' : 'Select all'}
					</Button>
				</div>
				<p className="text-sm text-muted-foreground">
					Keys can access your own files and collections. These permissions grant additional capabilities,
					limited by your account. Clearing all does not make a key read-only.
				</p>
				<CheckboxGroup
					aria-label="Permissions"
					value={scope}
					onChange={values => setScope(permissionIds.filter(permission => values.includes(permission)))}
					isDisabled={pending}
					className="gap-0 rounded-lg bg-background/50 p-4 ring-1 ring-white/7"
				>
					{Object.entries(accountPermissions).map(([permission, label]) => (
						<Checkbox
							key={permission}
							value={permission}
							label={label}
							className="min-h-8 pointer-coarse:min-h-11"
						/>
					))}
				</CheckboxGroup>
				{apiKey?.inheritsPermissions && (
					<p className="text-xs text-muted-foreground">
						Saving replaces this key’s inherited permissions with the selection above.
					</p>
				)}
			</div>
			{error && (
				<p role="alert" className="text-sm text-base-sunset-400">
					{error}
				</p>
			)}
			<div className="flex gap-2">
				<Button type="submit" variant="filled" isDisabled={pending}>
					{pending ? 'Saving…' : apiKey ? 'Save changes' : 'Create key'}
				</Button>
				<Button isDisabled={pending} onPress={onCancel}>
					Cancel
				</Button>
			</div>
		</Form>
	);
}
