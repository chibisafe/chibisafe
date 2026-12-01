import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { openAPIClient } from '@/lib/openAPIClient';
import { accountError, requireSuccess } from '@/utils/account';
import { requireOk } from '@/utils/management';
import type { paths } from '@/utils/openapiSchema';
import { broadcastIdentityChange } from '@/utils/sessionExpiry';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

type Session = paths['/api/v1/auth/sessions']['get']['responses']['200']['content']['application/json'][number];
export function SessionSettings() {
	const client = useQueryClient();
	const [selected, setSelected] = useState<Session | null>(null);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const query = useQuery({
		queryKey: ['account', 'sessions'],
		queryFn: async () => requireSuccess(await openAPIClient.GET('/api/v1/auth/sessions')),
		gcTime: 0
	});
	async function revoke() {
		if (!selected || pending) return;
		setPending(true);
		setError(null);
		try {
			requireOk(
				await openAPIClient.DELETE('/api/v1/auth/sessions/{id}', { params: { path: { id: selected.id } } })
			);
			if (selected.current) {
				client.clear();
				broadcastIdentityChange();
				window.location.assign('/auth/login');
				return;
			}
			setSelected(null);
			toast.success('Session revoked.');
			await query.refetch();
		} catch (error) {
			setError(accountError(error));
		} finally {
			setPending(false);
		}
	}
	return (
		<>
			<AccountFeedback
				pending={query.isPending}
				error={query.error}
				onRetry={() => void query.refetch()}
				loadingLabel="Loading sessions"
				empty={
					query.data?.length === 0
						? {
								icon: <MonitorIcon />,
								title: 'No active sessions',
								description: 'Your logged-in devices appear here.'
							}
						: undefined
				}
			>
				<ul className="divide-y divide-white/7">
					{query.data?.map(session => (
						<li key={session.id} className="flex flex-wrap items-start justify-between gap-4 py-5">
							<div className="min-w-0 flex-1 space-y-2">
								<p className="text-sm font-medium text-highlight">
									{session.current ? 'This session' : 'Other session'}
									{session.impersonated && (
										<span className="ml-2 text-xs text-muted-foreground">Impersonated</span>
									)}
								</p>
								<p className="break-words text-sm text-muted-foreground">
									{session.userAgent || 'Unknown device'}
								</p>
								<p className="text-xs text-muted-foreground tabular-nums">
									IP: {session.ipAddress || 'Unknown'}
									<br />
									Signed in {new Date(session.createdAt).toLocaleString()}
									<br />
									Expires {new Date(session.expiresAt).toLocaleString()}
								</p>
							</div>
							<Button
								onPress={() => {
									setError(null);
									setSelected(session);
								}}
							>
								Revoke
							</Button>
						</li>
					))}
				</ul>
			</AccountFeedback>
			{selected && (
				<ManagementDialog
					title={selected.current ? 'Sign out of this session?' : 'Revoke session?'}
					description={
						selected.current
							? 'You will be signed out of this browser immediately.'
							: 'This device will need to sign in again. Your other sessions remain active.'
					}
					pending={pending}
					error={error}
					onClose={() => setSelected(null)}
					onConfirm={() => void revoke()}
					confirmText={selected.current ? 'Sign out' : 'Revoke session'}
					destructive
				/>
			)}
		</>
	);
}
