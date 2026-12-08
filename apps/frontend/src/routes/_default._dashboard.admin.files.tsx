import { AdminFilesBrowser } from '@/components/admin/AdminFilesBrowser';
import { type GallerySearch, parseGallerySearch } from '@/utils/gallerySearch';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/files')({
	validateSearch: (search: Record<string, unknown>): GallerySearch & { ip?: string; userUuid?: string } => ({
		...parseGallerySearch(search),
		ip: typeof search.ip === 'string' ? search.ip.trim().slice(0, 100) || undefined : undefined,
		userUuid: typeof search.userUuid === 'string' && search.userUuid ? search.userUuid.slice(0, 100) : undefined
	}),
	head: ({ match }) => ({ meta: [{ title: `All files | ${match.context.siteSettings.siteName}` }] }),
	component: Page
});
function Page() {
	const search = Route.useSearch();
	const { userUuid, ip } = search;
	return <AdminFilesBrowser ip={ip} userUuid={userUuid} />;
}
