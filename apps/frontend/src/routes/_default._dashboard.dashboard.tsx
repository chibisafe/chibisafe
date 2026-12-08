import { LibraryRouteError } from '@/components/library/LibraryRouteError';
import { LibrarySkeleton } from '@/components/library/LibrarySkeleton';
import { Overview } from '@/components/library/Overview';
import { overviewQueryOptions, prepareRouteQuery } from '@/utils/navigationQueries';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/dashboard')({
	loader: ({ context, location }) =>
		prepareRouteQuery(context.queryClient, overviewQueryOptions(context.viewer!.uuid), location.href),
	pendingComponent: () => <LibrarySkeleton kind="files" />,
	errorComponent: LibraryRouteError,
	head: ({ match }) => ({ meta: [{ title: `Overview | ${match.context.siteSettings.siteName}` }] }),
	component: Overview
});
