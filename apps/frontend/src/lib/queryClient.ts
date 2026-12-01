import { retryApiQuery } from '@/utils/sessionQueries';
import { QueryClient } from '@tanstack/react-query';

// A router owns its cache. Server routers are created per request, never shared between users.
export function createQueryClient() {
	return new QueryClient({
		defaultOptions: { queries: { staleTime: 60_000, retry: retryApiQuery } }
	});
}
