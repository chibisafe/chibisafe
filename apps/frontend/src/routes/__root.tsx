import { Providers } from '@/components/Providers';
import { TailwindIndicator } from '@/components/TailwindIndicator';
import { brandingQuery } from '@/lib/branding.functions';
import { getPublicOrigin } from '@/lib/publicSharing.functions';
import { publicSiteSettingsQuery } from '@/lib/publicSiteSettings.functions';
import { NO_INDEX } from '@/utils/crawling';
import { sharingMetadata, siteSharingImage } from '@/utils/sharingMetadata';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from '@tanstack/react-router';
import { Toaster } from 'sonner';
import '@/styles/globals.css';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
	beforeLoad: async ({ context }) => {
		const [siteOrigin, siteSettings] = await Promise.all([
			context.queryClient.ensureQueryData({
				queryKey: ['site', 'origin'],
				queryFn: () => getPublicOrigin(),
				staleTime: Number.POSITIVE_INFINITY
			}),
			context.queryClient.fetchQuery(publicSiteSettingsQuery()),
			context.queryClient.ensureQueryData(brandingQuery())
		]);
		return { siteOrigin, siteSettings };
	},
	head: ({ match }) => {
		const {
			siteOrigin,
			siteSettings: { siteName, sharingImageVersion }
		} = match.context;
		const metadata = sharingMetadata({
			siteName,
			title: siteName,
			url: `${siteOrigin}/`,
			image: siteSharingImage(siteOrigin, siteName, sharingImageVersion)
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
			<body className="isolate bg-background">
				<Providers>
					<SiteBackground />
					<Outlet />
					<Toaster theme="dark" />
				</Providers>
				<TailwindIndicator />
				<Scripts />
			</body>
		</html>
	);
}

function SiteBackground() {
	const { data } = useQuery(brandingQuery());
	return data?.background ? (
		<img
			src={data.background}
			alt=""
			className="pointer-events-none fixed inset-0 -z-10 size-full object-cover opacity-25"
		/>
	) : null;
}
