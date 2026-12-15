import { CollectionBrowser } from '@/components/library/CollectionBrowser';
import { galleryCollectionSort } from '@/utils/gallerySearch';
import { collectionQueryOptions, prepareRouteQuery } from '@/utils/navigationQueries';
import { createFileRoute } from '@tanstack/react-router';
export const Route = createFileRoute('/_default/_dashboard/folders/')({
	loaderDeps: ({ search }) => search,
	loader: ({ context, location, deps }) =>
		prepareRouteQuery(
			context.queryClient,
			collectionQueryOptions(
				context.viewer!.uuid,
				'folders',
				(deps.page ?? 1) - 1,
				deps.search,
				galleryCollectionSort(deps)
			),
			location.href
		),
	head: ({ match }) => ({ meta: [{ title: `Folders | ${match.context.siteSettings.siteName}` }] }),
	component: Page
});
function Page() {
	return <CollectionBrowser kind="folders" />;
}
