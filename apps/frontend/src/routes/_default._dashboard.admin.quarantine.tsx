import { AdminFilesBrowser } from '@/components/admin/AdminFilesBrowser';
import { type GallerySearch, parseGallerySearch } from '@/utils/gallerySearch';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/admin/quarantine')({
	validateSearch: (search: Record<string, unknown>): GallerySearch & { ip?: string } => ({
		...parseGallerySearch(search),
		ip: typeof search.ip === 'string' ? search.ip.trim().slice(0, 100) || undefined : undefined
	}),
	head: ({ match }) => ({ meta: [{ title: `Quarantined files | ${match.context.siteSettings.siteName}` }] }),
	component: Page
});
function Page() {
	const { ip } = Route.useSearch();
	return <AdminFilesBrowser quarantine ip={ip} />;
}
