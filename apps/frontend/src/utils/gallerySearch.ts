import {
	type SourceSearchParams,
	parseSourceSearch,
	sourceFilterSearch,
	sourceSearchFilters
} from '@/utils/fileSource';
import { type FileSort, type FileView, fileSortOptions } from '@/utils/filesBrowser';
import { parseLibraryPage } from '@/utils/libraryPagination';
import type { FileSearch } from '@/utils/libraryQueries';

export type GallerySearch = SourceSearchParams & {
	page?: number;
	search?: string;
	sort?: FileSort;
	view?: FileView;
	tags?: string;
	withoutFolders?: boolean;
	type?: FileSearch['type'];
	dateFrom?: string;
	dateTo?: string;
};

function parseDate(value: unknown): string | undefined {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
}

export function parseGallerySearch(search: Record<string, unknown>): GallerySearch {
	const type = ['image', 'video', 'audio', 'document', 'other'] as const;
	const sort = fileSortOptions.find(option => option.id === search.sort)?.id;
	return {
		...parseSourceSearch(search),
		page: parseLibraryPage(search.page),
		search: typeof search.search === 'string' ? search.search.trim().slice(0, 200) || undefined : undefined,
		sort: sort === 'newest' ? undefined : sort,
		view: search.view === 'list' || search.view === 'masonry' ? search.view : undefined,
		tags:
			typeof search.tags === 'string' ? search.tags.split(',').filter(Boolean).join(',') || undefined : undefined,
		withoutFolders: search.withoutFolders === true ? true : undefined,
		type: type.find(value => value === search.type),
		dateFrom: parseDate(search.dateFrom),
		dateTo: parseDate(search.dateTo)
	};
}

export function galleryFileFilters(search: GallerySearch, folderUuid?: string) {
	return {
		...sourceSearchFilters(search),
		type: search.type,
		withoutFolders: folderUuid ? undefined : search.withoutFolders,
		dateFrom: search.dateFrom,
		dateTo: search.dateTo
	};
}

export function galleryFilterSearch(filters: Partial<ReturnType<typeof galleryFileFilters>>): Partial<GallerySearch> {
	return {
		...sourceFilterSearch(filters),
		type: filters.type,
		withoutFolders: filters.withoutFolders,
		dateFrom: filters.dateFrom,
		dateTo: filters.dateTo
	};
}

export function galleryFileSearch(search: GallerySearch, folderUuid?: string): FileSearch {
	return {
		scope: { kind: 'personal' },
		...galleryFileFilters(search, folderUuid),
		query: search.search,
		sort: search.sort === 'name' ? 'name-asc' : (search.sort ?? 'newest'),
		tagUuids: search.tags?.split(',').filter(Boolean)
	};
}

export function galleryCollectionSort(search: GallerySearch) {
	return search.sort === 'name'
		? 'name-asc'
		: search.sort === 'oldest' || search.sort === 'name-desc'
			? search.sort
			: 'newest';
}
