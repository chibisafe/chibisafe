import { UploadsBrowser } from '@/components/Masonries/files/UploadsBrowser';
import { LibraryRouteError } from '@/components/library/LibraryRouteError';
import { UploadsPending } from '@/components/library/LibrarySkeleton';
import { galleryFileSearch, parseGallerySearch } from '@/utils/gallerySearch';
import { filesQueryOptions, prepareRouteQuery } from '@/utils/navigationQueries';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/uploads')({
	validateSearch: parseGallerySearch,
	loaderDeps: ({ search }) => search,
	loader: ({ context, location, deps }) =>
		prepareRouteQuery(
			context.queryClient,
			filesQueryOptions(context.viewer!.uuid, galleryFileSearch(deps), (deps.page ?? 1) - 1),
			location.href
		),
	pendingComponent: UploadsPending,
	errorComponent: LibraryRouteError,
	head: () => ({ meta: [{ title: 'Files | chibisafe' }] }),
	component: Page
});

function Page() {
	return <UploadsBrowser />;
}
