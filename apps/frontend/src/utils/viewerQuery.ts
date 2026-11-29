import { getViewer } from '@/lib/session.functions';
import { queryOptions } from '@tanstack/react-query';

export const viewerQueryKey = ['session', 'viewer'] as const;
export const viewerQueryOptions = () =>
	queryOptions({
		queryKey: viewerQueryKey,
		queryFn: ({ signal }) => getViewer({ signal }),
		staleTime: 30_000,
		retry: false
	});
