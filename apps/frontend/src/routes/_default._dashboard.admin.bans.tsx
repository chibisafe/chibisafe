import { PageHeader } from '@/components/PageHeader';
import { Panel } from '@/components/Panel';
import { LibraryError } from '@/components/library/LibraryError';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { PaginationSummary } from '@/components/library/Pagination';
import { useViewer } from '@/hooks/useViewer';
import { bansQueryOptions } from '@/utils/adminNavigationQueries';
import { prepareRouteQuery } from '@/utils/navigationQueries';
import { useQuery } from '@tanstack/react-query';

import { IpBanCreateDialog } from '@/components/dialogs/bans/IpBanCreateDialog';
import { IpBanTable } from '@/components/tables/IpBanTable';
import { Outlet, createFileRoute, useMatches } from '@tanstack/react-router';
export const Route = createFileRoute('/_default/_dashboard/admin/bans')({
	loader: ({ context, location }) => {
		if (location.pathname.replace(/\/$/, '') !== '/admin/bans') return;
		return prepareRouteQuery(context.queryClient, bansQueryOptions(context.viewer!.uuid), location.href);
	},
	head: ({ match }) => ({ meta: [{ title: `IP Bans | ${match.context.siteSettings.siteName}` }] }),
	component: Page
});

function Page() {
	const hasDetail = useMatches({
		select: matches => matches.some(match => match.routeId === '/_default/_dashboard/admin/bans/$uuid')
	});
	if (hasDetail) return <Outlet />;
	return <BansPage />;
}

function BansPage() {
	const viewer = useViewer();
	const query = useQuery(bansQueryOptions(viewer!.uuid));
	const data = query.data;

	return (
		<>
			<PageHeader
				label="IP bans"
				title="Blocked IP addresses"
				summary={
					query.isPending ? (
						'Loading IP bans…'
					) : query.isError ? (
						'IP bans unavailable'
					) : (
						<PaginationSummary count={data?.count ?? 0} />
					)
				}
				actions={<IpBanCreateDialog />}
			/>
			<Panel>
				<LibraryError error={query.error} retry={() => void query.refetch()} />
				{query.isPending ? <LibrarySkeleton kind="files" /> : <IpBanTable data={data} />}
			</Panel>
		</>
	);
}
