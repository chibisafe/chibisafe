import { Providers } from '@/components/Providers';
import { TailwindIndicator } from '@/components/TailwindIndicator';
import { getPublicOrigin } from '@/lib/publicSharing.functions';
import { NO_INDEX } from '@/utils/crawling';
import { SITE_NAME, sharingMetadata, staticSharingImage } from '@/utils/sharingMetadata';
import type { QueryClient } from '@tanstack/react-query';
import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from '@tanstack/react-router';
import { Toaster } from 'sonner';
import '@/styles/globals.css';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
	beforeLoad: async ({ context }) => ({
		siteOrigin: await context.queryClient.ensureQueryData({
			queryKey: ['site', 'origin'],
			queryFn: () => getPublicOrigin(),
			staleTime: Number.POSITIVE_INFINITY
		})
	}),
	head: ({ match }) => {
		const metadata = sharingMetadata({
			title: SITE_NAME,
			url: `${match.context.siteOrigin}/`,
			image: staticSharingImage(match.context.siteOrigin)
		});
		return {
			meta: [
				{ charSet: 'utf-8' },
				{ name: 'viewport', content: 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1' },
				{ name: 'robots', content: NO_INDEX },
				...metadata.meta
			],
			links: [
				{ rel: 'icon', href: '/favicon.ico', sizes: 'any' },
				{ rel: 'icon', href: '/favicon-32x32.png', type: 'image/png', sizes: '32x32' },
				{ rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
				{ rel: 'manifest', href: '/site.webmanifest' }
			]
		};
	},
	component: Root
});

function Root() {
	return (
		<html lang="en" suppressHydrationWarning className="antialiased">
			<head>
				<HeadContent />
			</head>
			<body className="bg-background">
				<Providers>
					<Outlet />
					<Toaster theme="dark" />
				</Providers>
				<TailwindIndicator />
				<Scripts />
			</body>
		</html>
	);
}
