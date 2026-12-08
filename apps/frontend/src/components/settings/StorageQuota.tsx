import { Button } from '@/components/ui/Button';
import { useViewer } from '@/hooks/useViewer';
import { openAPIClient } from '@/lib/openAPIClient';
import { requireSuccess } from '@/utils/account';
import { formatBytes } from '@/utils/file';
import { useQuery } from '@tanstack/react-query';

export function StorageQuota({ used }: { readonly used: number }) {
	const viewer = useViewer();
	const query = useQuery({
		queryKey: ['account', 'storage', viewer?.uuid],
		queryFn: async ({ signal }) => requireSuccess(await openAPIClient.GET('/api/v1/users/me', { signal })),
		enabled: Boolean(viewer),
		gcTime: 0
	});
	const quota = query.data?.storageQuota;
	return (
		<div className="relative mt-3">
			{query.isPending && <output className="text-xs text-muted-foreground">Loading storage quota…</output>}
			{query.isError && (
				<div className="flex flex-wrap items-center gap-2">
					<p role="alert" className="text-xs text-base-sunset-400">
						Could not load storage quota.
					</p>
					<Button onPress={() => void query.refetch()}>Retry</Button>
				</div>
			)}
			{quota !== undefined && (
				<>
					<p className="text-xs text-muted-foreground">
						{quota === -1 ? 'Unlimited storage' : `Storage quota of ${formatBytes(quota)}`}
					</p>
					{quota > 0 && (
						<progress
							aria-label="Storage quota used"
							value={Math.min(used, quota)}
							max={quota}
							className="mt-2 h-2 w-full overflow-hidden rounded-full accent-accent [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-accent"
						/>
					)}
				</>
			)}
		</div>
	);
}
