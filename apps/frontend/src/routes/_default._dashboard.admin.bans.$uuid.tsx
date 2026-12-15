import { FilesMasonry } from '@/components/Masonries/files/FilesMasonry';
import { FilesMasonryModal } from '@/components/Masonries/files/FilesMasonryModal';
import { FilesMasonryToolbar } from '@/components/Masonries/files/FilesMasonryToolbar';
import { Panel } from '@/components/Panel';
import { LibraryError } from '@/components/library/LibraryError';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { BreadcrumbItem, Breadcrumbs } from '@/components/ui/Breadcrumbs';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useViewer } from '@/hooks/useViewer';
import { banFilesQueryOptions } from '@/utils/adminNavigationQueries';
import { prepareRouteQuery } from '@/utils/navigationQueries';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/bans/$uuid')({
	loader: ({ params, context, location }) =>
		prepareRouteQuery(context.queryClient, banFilesQueryOptions(context.viewer!.uuid, params.uuid), location.href),
	head: ({ match }) => ({ meta: [{ title: `IP files | ${match.context.siteSettings.siteName}` }] }),
	component: Page
});

function Page() {
	const { uuid } = Route.useParams();
	const viewer = useViewer();
	const query = useQuery(banFilesQueryOptions(viewer!.uuid, uuid));
	const { ipBanData, files: data } = query.data ?? {};
	useDocumentTitle(`${ipBanData?.ip ?? 'IP'} files`);

	return (
		<>
			<Panel
				title={
					<Breadcrumbs>
						<BreadcrumbItem href="/uploads">Home</BreadcrumbItem>
						<BreadcrumbItem href="/admin/bans">Bans</BreadcrumbItem>
						<BreadcrumbItem>{ipBanData?.ip ?? 'IP'}</BreadcrumbItem>
					</Breadcrumbs>
				}
			>
				<FilesMasonryToolbar />
			</Panel>
			<Panel>
				<LibraryError error={query.error} retry={() => void query.refetch()} />
				{query.isPending ? (
					<LibrarySkeleton kind="files" />
				) : (
					<FilesMasonry data={data} isAdmin={viewer?.permissions.canManageFiles} />
				)}
			</Panel>
			<FilesMasonryModal isAdmin={viewer?.permissions.canManageFiles} />
		</>
	);
}
