import { openAPIClient } from '@/lib/openAPIClient';
import type { paths } from '@/utils/openapiSchema';

type SearchOperation = paths['/api/v1/search']['post'];
export type FileSearch = SearchOperation['requestBody']['content']['application/json'];
type FileDetail = paths['/api/v1/files/{uuid}']['get']['responses'][200]['content']['application/json'];

export async function searchFiles(
	body: FileSearch,
	pagination: { limit: number; offset: number },
	signal?: AbortSignal,
	client = openAPIClient
) {
	const { data, error } = await client.POST('/api/v1/search', {
		body,
		params: { query: pagination },
		signal
	});
	if (error || !data) throw new Error(error?.message ?? 'Unable to load files. Please try again.');
	return data;
}

export async function loadFileMemberships(uuids: readonly string[], signal?: AbortSignal, client = openAPIClient) {
	const results: Pick<FileDetail, 'uuid' | 'folders' | 'tags'>[] = [];
	// Bound requests when a selection spans many pages. The caller caches the complete snapshot.
	for (let offset = 0; offset < uuids.length; offset += 4) {
		signal?.throwIfAborted();
		const batch = await Promise.all(
			uuids.slice(offset, offset + 4).map(async uuid => {
				const { data, error } = await client.GET('/api/v1/files/{uuid}', {
					params: { path: { uuid } },
					signal
				});
				if (error || !data) throw new Error(error?.message ?? 'Unable to load memberships.');
				return { uuid: data.uuid, folders: data.folders, tags: data.tags };
			})
		);
		results.push(...batch);
	}
	return results;
}
