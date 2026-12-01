import { createQueryClient } from '@/lib/queryClient';
import { viewerQueryKey } from '@/utils/viewerQuery';
import { dehydrate, hydrate } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';

function createAppRouter() {
	const queryClient = createQueryClient();
	return createRouter({
		routeTree,
		context: { queryClient },
		scrollRestoration: true,
		defaultPreload: 'intent',
		defaultPreloadStaleTime: 0,
		defaultPendingMs: 100,
		defaultPendingMinMs: 0,
		// Only completed REST/identity queries are serialized; no promises or mutation state.
		dehydrate: () => ({
			queryClientState: JSON.stringify(dehydrate(queryClient, { shouldDehydrateMutation: () => false }))
		}),
		hydrate: (state: { queryClientState: string }) => hydrate(queryClient, JSON.parse(state.queryClientState))
	});
}

let browserRouter: ReturnType<typeof createAppRouter> | undefined;

export function getRouter() {
	if (typeof window === 'undefined') return createAppRouter();
	if (!browserRouter) browserRouter = createAppRouter();
	return browserRouter;
}

export async function invalidateRoutes() {
	if (typeof window === 'undefined') return;
	const router = getRouter();
	// Legacy server-function mutations must also invalidate stable query cache entries.
	await router.options.context.queryClient.invalidateQueries({ queryKey: viewerQueryKey, refetchType: 'none' });
	await Promise.all([
		router.options.context.queryClient.invalidateQueries({ queryKey: ['library'] }),
		router.options.context.queryClient.invalidateQueries({ queryKey: ['admin'] }),
		router.invalidate()
	]);
}

declare module '@tanstack/react-router' {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
