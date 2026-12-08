import { CollectionBrowser } from '@/components/library/CollectionBrowser';
import { galleryCollectionSort, parseGallerySearch } from '@/utils/gallerySearch';
import { collectionQueryOptions, prepareRouteQuery } from '@/utils/navigationQueries';
import { Outlet, createFileRoute, useMatches } from '@tanstack/react-router';
export const Route = createFileRoute('/_default/_dashboard/tags')({
	validateSearch: parseGallerySearch,
	loaderDeps: ({ search }) => search,
	loader: ({ context, location, deps }) => {
		if (location.pathname.replace(/\/$/, '') !== '/tags') return;
		return prepareRouteQuery(
			context.queryClient,
			collectionQueryOptions(
				context.viewer!.uuid,
				'tags',
				(deps.page ?? 1) - 1,
				deps.search,
				galleryCollectionSort(deps)
			),
			location.href
		);
	},
	head: ({ match }) => ({ meta: [{ title: `Tags | ${match.context.siteSettings.siteName}` }] }),
	component: Page
});
function Page() {
	const hasDetail = useMatches({
		select: matches => matches.some(match => match.routeId === '/_default/_dashboard/tags/$uuid')
	});
	if (hasDetail) return <Outlet />;
	return <CollectionBrowser kind="tags" />;
}
