import { openAPIClient } from '@/lib/openAPIClient';
import { searchFiles } from '@/utils/libraryQueries';

export function recentFiles(signal?: AbortSignal, client = openAPIClient) {
	return searchFiles({ scope: { kind: 'personal' }, sort: 'newest' }, { limit: 5, offset: 0 }, signal, client);
}

export async function loadOverview(signal?: AbortSignal, client = openAPIClient) {
	const [files, folders, tags] = await Promise.all([
		recentFiles(signal, client),
		client.GET('/api/v1/folders', { params: { query: { limit: 4, offset: 0, sort: 'updated' } }, signal }),
		client.GET('/api/v1/tags', { params: { query: { limit: 4, offset: 0, sort: 'updated' } }, signal })
	]);
	if (folders.error || !folders.data) throw new Error(folders.error?.message ?? 'Unable to load folders.');
	if (tags.error || !tags.data) throw new Error(tags.error?.message ?? 'Unable to load tags.');
	return { files, folders: folders.data, tags: tags.data };
}

export type OverviewData = Awaited<ReturnType<typeof loadOverview>>;
