import { MobileDashboardNavigation } from '@/components/MobileDashboardNavigation';
import { Sidebar } from '@/components/Sidebar';
import { LibraryRouteError } from '@/components/library/LibraryRouteError';
import { LibraryUploads } from '@/components/library/LibraryUploads';
import { UploadQueue } from '@/components/library/UploadQueue';
import { PaletteLauncher } from '@/components/palette/PaletteLauncher';
import { SettingsDialog } from '@/components/settings/SettingsDialog';
import { UploadQueueProvider } from '@/hooks/useUploadQueue';
import { ViewerContext } from '@/hooks/useViewer';
import { loginRedirectHref } from '@/utils/auth';
import { viewerQueryOptions } from '@/utils/viewerQuery';
import { Outlet, createFileRoute, redirect, useMatches } from '@tanstack/react-router';

export const Route = createFileRoute('/_default')({
	beforeLoad: async ({ location, context }) => {
		const isPublic = location.pathname === '/' || location.pathname.startsWith('/share/');
		const viewer = await context.queryClient.fetchQuery(viewerQueryOptions()).catch(error => {
			if (isPublic) return null;
			throw error;
		});
		if (!isPublic && !viewer) throw redirect({ href: loginRedirectHref(location.href), replace: true });
		return { viewer };
	},
	loader: ({ context }) => context.viewer,
	errorComponent: LibraryRouteError,
	component: DefaultLayout
});

function DefaultLayout() {
	const viewer = Route.useLoaderData();
	const guestEnabled = Route.useRouteContext({ select: context => context.siteSettings.guestEnabled });
	// Follow the presented matches: location changes before the next page finishes loading.
	const { isHome, isDashboard, isStyle, folderUuid, tagUuid } = useMatches({
		select: matches => ({
			isHome: matches.some(match => match.routeId === '/_default/'),
			isDashboard: matches.some(match => match.routeId === '/_default/_dashboard'),
			isStyle: matches.some(match => match.routeId === '/_default/style'),
			folderUuid: matches.find(match => match.routeId === '/_default/_dashboard/folders/$uuid')?.params.uuid,
			tagUuid: matches.find(match => match.routeId === '/_default/_dashboard/tags/$uuid')?.params.uuid
		}),
		structuralSharing: true
	});
	const layout = (
		<div className="min-h-dvh flex flex-col md:flex-row">
			{viewer && (isDashboard || isStyle) && (
				<>
					<SettingsDialog />
					<PaletteLauncher key={viewer.uuid} />
					<aside data-marquee-exclude className="hidden shrink-0 self-start md:mr-2 md:block">
						<Sidebar />
					</aside>
					<MobileDashboardNavigation />
				</>
			)}
			<div className="min-w-0 flex-1 p-4 gap-4 flex flex-col">
				<Outlet />
			</div>
		</div>
	);
	return (
		<ViewerContext value={viewer}>
			{viewer || guestEnabled === true ? (
				<UploadQueueProvider key={viewer?.uuid ?? 'guest'} guest={!viewer}>
					{viewer && (isHome || isDashboard) && (
						<LibraryUploads folderUuid={folderUuid} tagUuid={tagUuid} isDashboard={isDashboard} />
					)}
					<UploadQueue guest={!viewer} />
					{layout}
				</UploadQueueProvider>
			) : (
				layout
			)}
		</ViewerContext>
	);
}
