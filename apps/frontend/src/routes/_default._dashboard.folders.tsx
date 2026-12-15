import { parseGallerySearch } from '@/utils/gallerySearch';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_default/_dashboard/folders')({
	validateSearch: parseGallerySearch
});
