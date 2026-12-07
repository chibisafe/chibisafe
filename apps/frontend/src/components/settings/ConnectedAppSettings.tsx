import { ManagementDialog } from '@/components/dialogs/ManagementDialog';
import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { Button } from '@/components/ui/Button';
import { openAPIClient } from '@/lib/openAPIClient';
import type { paths } from '@/utils/openapiSchema';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PlugIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

type Connection =
	paths['/api/v1/auth/connections']['get']['responses']['200']['content']['application/json']['connections'][number];
type ConnectionError = paths['/api/v1/auth/connections']['get']['responses']['403']['content']['application/json'];

function connectionError(error: ConnectionError | undefined, fallback: string) {
	return new Error(error && 'message' in error ? error.message : (error?.error_description ?? fallback));
}

export function ConnectedAppSettings() {
	const [selected, setSelected] = useState<Connection | null>(null);
	const query = useQuery({
		queryKey: ['account', 'connected-apps'],
		queryFn: async ({ signal }) => {
			const { data, error } = await openAPIClient.GET('/api/v1/auth/connections', { signal });
			if (!data) throw connectionError(error, 'Could not load connected apps.');
			return data;
		},
		gcTime: 0
	});
	const revoke = useMutation({
		mutationFn: async (input: { id: string; nonce: string }) => {
			const { response, error } = await openAPIClient.POST('/api/v1/auth/connections/revoke', { body: input });
			if (!response.ok) throw connectionError(error, 'Could not revoke access. Please try again.');
		},
		onSuccess: async () => {
			await query.refetch();
			setSelected(null);
			toast.success('App access revoked.');
		}
	});
	const nonce = query.data?.nonce;

	return (
		<>
			<AccountFeedback
				pending={query.isPending}
				error={query.error}
				onRetry={() => void query.refetch()}
				loadingLabel="Loading connected apps"
				empty={
					query.data?.connections.length === 0
						? {
								icon: <PlugIcon />,
								title: 'No connected apps',
								description: 'Apps appear here after you approve access to your account.'
							}
						: undefined
				}
			>
				<ul className="divide-y divide-white/7">
					{query.data?.connections.map(connection => (
						<li key={connection.id} className="flex flex-wrap items-start justify-between gap-4 py-5">
							<div className="min-w-0 flex-1 basis-44 space-y-2">
								<p className="break-words text-sm font-medium text-highlight">
									{connection.clientName}
								</p>
								<ul aria-label="Granted permissions" className="flex flex-wrap gap-1.5">
									{connection.scopes.map(scope => (
										<li
											key={scope}
											className="rounded-md bg-white/5 px-2 py-1 text-xs text-default"
										>
											{scope}
										</li>
									))}
								</ul>
								<p className="text-xs text-muted-foreground tabular-nums">
									Connected {new Date(connection.createdAt).toLocaleString()}
									<br />
									Expires {new Date(connection.expiresAt).toLocaleString()}
								</p>
							</div>
							<Button
								aria-label={`Revoke access for ${connection.clientName}`}
								onPress={() => {
									revoke.reset();
									setSelected(connection);
								}}
							>
								Revoke access
							</Button>
						</li>
					))}
				</ul>
			</AccountFeedback>
			{selected && nonce && (
				<ManagementDialog
					title="Revoke app access?"
					description={`${selected.clientName} will lose access immediately. You can reconnect it from the app.`}
					pending={revoke.isPending}
					error={revoke.error?.message}
					onClose={() => setSelected(null)}
					onConfirm={() => revoke.mutate({ id: selected.id, nonce })}
					confirmText="Revoke access"
					destructive
				/>
			)}
		</>
	);
}
