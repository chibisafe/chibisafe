import { getLibraryClient } from '@/lib/libraryClient';
import { type FileSearch, searchFiles } from '@/utils/libraryQueries';
import type { paths } from '@/utils/openapiSchema';
import { loadOverview } from '@/utils/overviewQuery';
import { loadProtected, sessionResult } from '@/utils/protectedLoader';
import { retryApiQuery } from '@/utils/sessionQueries';
import { type FetchQueryOptions, type QueryClient, type QueryKey, queryOptions } from '@tanstack/react-query';

import { LIBRARY_PAGE_SIZE } from '@/utils/libraryPagination';

export function filesQueryOptions(owner: string, body: FileSearch, page = 0) {
	const pagination = { limit: LIBRARY_PAGE_SIZE, offset: page * LIBRARY_PAGE_SIZE };
	return queryOptions({
		queryKey: ['library', 'files', owner, body, pagination],
		queryFn: ({ signal }) => searchFiles(body, pagination, signal, getLibraryClient()),
		retry: (count, error) => retryApiQuery(count, error, 1)
	});
}

export function overviewQueryOptions(owner: string) {
	return queryOptions({
		queryKey: ['library', 'overview', owner],
		queryFn: ({ signal }) => loadOverview(signal, getLibraryClient()),
		retry: (count, error) => retryApiQuery(count, error, 1)
	});
}

export function collectionQueryOptions(
	owner: string,
	kind: 'folders' | 'tags',
	page = 0,
	search = '',
	sort: NonNullable<paths['/api/v1/folders']['get']['parameters']['query']>['sort'] = 'newest',
	limit = LIBRARY_PAGE_SIZE
) {
	return queryOptions({
		queryKey: ['library', kind, owner, { page, search, sort, limit }],
		queryFn: async ({ signal }) => {
			const params = {
				query: { limit, offset: page * limit, query: search || undefined, sort }
			};
			const client = getLibraryClient();
			if (kind === 'folders') {
				const { data, error } = await client.GET('/api/v1/folders', { params, signal });
				if (error || !data) throw new Error(error?.message ?? 'Unable to load folders.');
				return { kind: 'folders' as const, data };
			}
			const { data, error } = await client.GET('/api/v1/tags', { params, signal });
			if (error || !data) throw new Error(error?.message ?? 'Unable to load tags.');
			return { kind: 'tags' as const, data };
		}
	});
}

// Complete SSR data before serialization. Client navigation starts the same query without
// blocking the destination shell; prefetchQuery records errors for the component's retry UI.
export async function prepareRouteQuery<T, TKey extends QueryKey>(
	client: QueryClient,
	options: FetchQueryOptions<T, Error, T, TKey>,
	href: string
) {
	if (typeof window === 'undefined') {
		await loadProtected(
			sessionResult(() => client.fetchQuery(options)),
			href
		);
	} else {
		void client.prefetchQuery(options);
	}
}

export function folderQueryOptions(owner: string, uuid: string) {
	return queryOptions({
		queryKey: ['library', 'folder', owner, uuid],
		queryFn: async ({ signal }) => {
			const { data, error } = await getLibraryClient().GET('/api/v1/folders/{uuid}', {
				params: { path: { uuid } },
				signal
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load folder.');
			return data;
		}
	});
}

export function tagQueryOptions(owner: string, uuid: string) {
	return queryOptions({
		queryKey: ['library', 'tag', owner, uuid],
		queryFn: async ({ signal }) => {
			const { data, error } = await getLibraryClient().GET('/api/v1/tags/{uuid}', {
				params: { path: { uuid } },
				signal
			});
			if (error || !data) throw new Error(error?.message ?? 'Unable to load tag.');
			return data;
		}
	});
}
