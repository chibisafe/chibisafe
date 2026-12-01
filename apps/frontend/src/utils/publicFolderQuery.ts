import { getPublicFolder } from '@/lib/publicSharing.functions';
import { queryOptions } from '@tanstack/react-query';

export function publicFolderQueryOptions(shareIdentifier: string) {
	return queryOptions({
		queryKey: ['library', 'public-folder', shareIdentifier],
		queryFn: ({ signal }) => getPublicFolder({ data: shareIdentifier, signal }),
		// Revalidate each visit. Revocation/expiry must not be hidden by the library cache.
		staleTime: 0,
		retry: false,
		refetchOnMount: false
	});
}
