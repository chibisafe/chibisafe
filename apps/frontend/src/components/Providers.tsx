'use client';

import { MarqueeSelectionArea } from '@/components/library/MarqueeSelection';
import { isUltrawideModeAtom } from '@/store/userSettings';
import { beforeSessionRedirect } from '@/utils/sessionExpiry';
import { QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
// import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { Provider as JotaiProvider, useAtomValue } from 'jotai';
import { type PropsWithChildren, useEffect } from 'react';
import { RouterProvider } from 'react-aria-components';

declare module 'react-aria-components' {
	interface RouterConfig {
		routerOptions: object;
	}
}

function Container({ children }: PropsWithChildren) {
	const isUltrawideMode = useAtomValue(isUltrawideModeAtom);
	// Keep the empty margins within reach of the file gallery's drag selection.
	return (
		<MarqueeSelectionArea>
			<div className={isUltrawideMode ? '' : 'container mx-auto'}>{children}</div>
		</MarqueeSelectionArea>
	);
}

export function Providers({ children }: PropsWithChildren) {
	const router = useRouter();
	const queryClient = router.options.context.queryClient;
	useEffect(() => {
		const unsubscribe = beforeSessionRedirect(() => queryClient.clear());
		const identityChanged = (event: StorageEvent) => {
			if (event.key !== 'chibisafe:identity-changed') return;
			queryClient.clear();
			window.location.reload();
		};
		window.addEventListener('storage', identityChanged);
		return () => {
			unsubscribe();
			window.removeEventListener('storage', identityChanged);
		};
	}, [queryClient]);
	return (
		<QueryClientProvider client={queryClient}>
			<JotaiProvider>
				<RouterProvider
					navigate={href => {
						void router.navigate({ href });
					}}
				>
					<Container>{children}</Container>
				</RouterProvider>
			</JotaiProvider>
			{/* <ReactQueryDevtools initialIsOpen={false} /> */}
		</QueryClientProvider>
	);
}
