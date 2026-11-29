import { AccountFeedback } from '@/components/settings/AccountFeedback';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import { formatBytes } from '@/utils/file';
import { useQuery } from '@tanstack/react-query';

export function StorageSettings() {
	const query = useQuery({
		queryKey: ['account', 'storage'],
		queryFn: async () => requireSuccess(await openAPIClient.GET('/api/v1/users/me')),
		gcTime: 0
	});
	const user = query.data;
	const quota = user?.storageQuota ?? 0;
	const used = user?.storageQuotaUsed ?? 0;
	return (
		<AccountFeedback error={query.error} pending={query.isPending} onRetry={() => void query.refetch()}>
			{user && (
				<div className="rounded-lg bg-background p-5 ring-1 ring-white/7">
					<p className="text-sm text-muted-foreground">Storage used</p>
					<p className="mt-2 text-3xl font-semibold tabular-nums text-highlight">{formatBytes(used)}</p>
					<p className="mt-1 text-sm text-muted-foreground">
						{quota === -1 ? 'Unlimited storage' : `of ${formatBytes(quota)}`}
					</p>
					{quota > 0 && (
						<progress
							aria-label="Storage used"
							value={Math.min(used, quota)}
							max={quota}
							className="mt-5 h-2 w-full overflow-hidden rounded-full accent-accent [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-accent"
						/>
					)}
				</div>
			)}
		</AccountFeedback>
	);
}
