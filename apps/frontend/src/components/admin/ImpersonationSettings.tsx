import { startImpersonation, stopImpersonation } from '@/actions/impersonation';
import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { uploadsQueueAtom } from '@/store/uploads';
import { accountError, requireSuccess } from '@/utils/account';
import { broadcastIdentityChange, handleSessionResult } from '@/utils/sessionExpiry';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { UserRoundCogIcon } from 'lucide-react';
import { useRef, useState } from 'react';

function useImpersonation(enabled = true) {
	return useQuery({
		queryKey: ['account', 'impersonation'],
		enabled,
		staleTime: 60_000,
		retry: false,
		queryFn: async ({ signal }) =>
			requireSuccess(await openAPIClient.GET('/api/v1/auth/impersonation', { signal })),
		gcTime: 0
	});
}
function useIdentitySwitch() {
	const client = useQueryClient();
	const uploads = useAtomValue(uploadsQueueAtom);
	const activeUploads = uploads.some(task =>
		['queued', 'uploading', 'assembling', 'retrying', 'cancelling'].includes(task.status)
	);
	const busy = useRef(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	async function run(action: () => Promise<{ error: string | null }>) {
		if (busy.current) return;
		if (activeUploads) {
			setError('Finish or pause your uploads before switching accounts.');
			return;
		}
		busy.current = true;
		setPending(true);
		setError(null);
		try {
			const result = handleSessionResult(await action());
			if (result.error) throw new Error(result.error);
			await client.cancelQueries();
			client.clear();
			broadcastIdentityChange();
			window.location.assign('/uploads');
		} catch (error) {
			setError(accountError(error));
			busy.current = false;
			setPending(false);
		}
	}
	return { run, pending, error, clearError: () => setError(null) };
}

export function ImpersonationSettings() {
	const viewer = useViewer();
	const status = useImpersonation();
	const [page, setPage] = useState(1);
	const [selected, setSelected] = useState<{ uuid: string; username: string } | null>(null);
	const mutation = useIdentitySwitch();
	const canImpersonate = Boolean(viewer?.permissions.canManageUsers && viewer.permissions.canManageRoles);
	const users = useQuery({
		queryKey: ['admin', 'impersonation-users', page],
		queryFn: async ({ signal }) =>
			requireSuccess(
				await openAPIClient.GET('/api/v1/users', {
					params: { query: { limit: 25, offset: (page - 1) * 25 } },
					signal
				})
			),
		enabled: canImpersonate,
		gcTime: 0
	});
	const permissionError =
		viewer && !canImpersonate
			? new Error(
					'Impersonation requires user and role management permissions. Other user management remains available.'
				)
			: null;
	return (
		<div className="space-y-5">
			<p className="rounded-lg bg-accent/8 p-4 text-pretty text-sm text-muted-foreground">
				Impersonation opens the user’s library with their permissions. Uploads, edits, and deletions affect
				their real account. Use the return banner to restore your admin session.
			</p>
			<AccountFeedback
				pending={status.isPending || (canImpersonate && users.isPending)}
				error={status.error ?? permissionError ?? users.error}
				onRetry={() => {
					void status.refetch();
					void users.refetch();
				}}
				loadingLabel="Loading users"
				empty={
					users.data?.results.length === 0
						? {
								icon: <UserRoundCogIcon />,
								title: 'No users found',
								description: 'Users will appear here when accounts are created.'
							}
						: undefined
				}
			>
				{(status.data?.canReturn || viewer?.impersonating) && (
					<p className="text-sm text-accent">Return to your own account before impersonating another user.</p>
				)}
				<ul className="divide-y divide-white/7">
					{users.data?.results.map(user => (
						<li key={user.uuid} className="flex flex-wrap items-center justify-between gap-3 py-4">
							<div className="min-w-0">
								<p className="break-words text-sm font-medium text-highlight">{user.username}</p>
								<p className="break-all text-xs text-muted-foreground">
									{user.uuid}
									{user.banned ? ' · Disabled' : ''}
									{viewer?.uuid === user.uuid ? ' · You' : ''}
								</p>
							</div>
							<Button
								isDisabled={
									!canImpersonate ||
									mutation.pending ||
									user.banned ||
									user.uuid === viewer?.uuid ||
									status.data?.canReturn ||
									viewer?.impersonating
								}
								onPress={() => {
									mutation.clearError();
									setSelected(user);
								}}
							>
								Impersonate
							</Button>
						</li>
					))}
				</ul>
				<div className="flex items-center justify-between gap-2">
					<Button isDisabled={page === 1 || users.isFetching} onPress={() => setPage(page - 1)}>
						Previous
					</Button>
					<span className="text-xs tabular-nums">Page {page}</span>
					<Button
						isDisabled={!users.data || page * 25 >= users.data.count || users.isFetching}
						onPress={() => setPage(page + 1)}
					>
						Next
					</Button>
				</div>
			</AccountFeedback>
			{selected && (
				<ManagementDialog
					title={`Impersonate ${selected.username}?`}
					description="This switches this browser to their account. Changes are real and all tabs share the session. Finish active uploads before continuing. Your admin session is saved so you can return."
					pending={mutation.pending}
					error={mutation.error}
					onClose={() => setSelected(null)}
					onConfirm={() => void mutation.run(() => startImpersonation({ data: { userUuid: selected.uuid } }))}
					confirmText="Switch to user"
				/>
			)}
		</div>
	);
}

export function ImpersonationBanner({ hasAdminSession = false }: { hasAdminSession?: boolean }) {
	const viewer = useViewer();
	const hasBackupSession = hasAdminSession || Boolean(viewer?.hasAdminSession);
	const status = useImpersonation(hasBackupSession);
	const mutation = useIdentitySwitch();
	const canReturn = hasBackupSession && status.data?.canReturn;
	if (!canReturn && !viewer?.impersonating) return null;
	return (
		<div
			aria-label="Impersonation session"
			className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-accent/12 px-4 py-3 text-sm ring-1 ring-accent/25"
		>
			<p className="text-highlight">Impersonating {viewer?.username ?? 'a user'}. Changes affect this account.</p>
			<Button
				isDisabled={mutation.pending || !canReturn}
				onPress={() => void mutation.run(() => stopImpersonation())}
			>
				{mutation.pending ? 'Returning…' : 'Return to admin'}
			</Button>
			{!canReturn && (
				<a href="/auth/login" className="text-accent underline">
					Sign in to your admin account
				</a>
			)}
			{mutation.error && (
				<p role="alert" className="w-full text-base-sunset-400">
					{mutation.error}
				</p>
			)}
		</div>
	);
}
