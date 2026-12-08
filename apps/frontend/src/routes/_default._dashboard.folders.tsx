import { CollectionBrowser } from '@/components/library/CollectionBrowser';
import { galleryCollectionSort, parseGallerySearch } from '@/utils/gallerySearch';
import { collectionQueryOptions, prepareRouteQuery } from '@/utils/navigationQueries';
import { Outlet, createFileRoute, useMatches } from '@tanstack/react-router';
export const Route = createFileRoute('/_default/_dashboard/folders')({
	validateSearch: parseGallerySearch,
	loaderDeps: ({ search }) => search,
	loader: ({ context, location, deps }) => {
		if (location.pathname.replace(/\/$/, '') !== '/folders') return;
		return prepareRouteQuery(
			context.queryClient,
			collectionQueryOptions(
				context.viewer!.uuid,
				'folders',
				(deps.page ?? 1) - 1,
				deps.search,
				galleryCollectionSort(deps)
			),
			location.href
		);
	},
	head: ({ match }) => ({ meta: [{ title: `Folders | ${match.context.siteSettings.siteName}` }] }),
	component: Page
});
function Page() {
	const hasDetail = useMatches({
		select: matches => matches.some(match => match.routeId === '/_default/_dashboard/folders/$uuid')
	});
	if (hasDetail) return <Outlet />;
	return <CollectionBrowser kind="folders" />;
}
