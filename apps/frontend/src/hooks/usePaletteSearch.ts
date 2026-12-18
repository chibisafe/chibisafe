import { searchFiles } from '@/utils/libraryQueries';
import { collectionQueryOptions, overviewQueryOptions } from '@/utils/navigationQueries';
import { recentFiles } from '@/utils/overviewQuery';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDebounceValue } from 'usehooks-ts';

export function usePaletteSearch(owner: string, term: string) {
	const client = useQueryClient();
	const [debounced] = useDebounceValue(term, 200);
	const waiting = Boolean(term && term !== debounced);
	const search = waiting ? '' : term;
	const overview = overviewQueryOptions(owner).queryKey;
	const options = { retry: false, staleTime: 15000, gcTime: 60000 };
	const files = useQuery({
		...options,
		queryKey: ['library', 'files', owner, 'palette', search],
		enabled: !waiting,
		queryFn: ({ signal }) =>
			search
				? searchFiles({ scope: { kind: 'personal' }, query: search }, { limit: 5, offset: 0 }, signal)
				: recentFiles(signal),
		initialData: () => (search ? undefined : client.getQueryData(overview)?.files),
		initialDataUpdatedAt: () =>
			client.getQueryState(overview)?.isInvalidated ? 0 : client.getQueryState(overview)?.dataUpdatedAt
	});
	const collections = { ...options, enabled: Boolean(search) };
	const folders = useQuery({ ...collectionQueryOptions(owner, 'folders', 0, search, 'newest', 3), ...collections });
	const tags = useQuery({ ...collectionQueryOptions(owner, 'tags', 0, search, 'newest', 3), ...collections });
	return {
		files: waiting ? undefined : files.data,
		folders: search ? folders.data?.data : undefined,
		tags: search ? tags.data?.data : undefined,
		loading: waiting || files.isLoading || folders.isLoading || tags.isLoading,
		errors: [
			!waiting && files.isError && 'files',
			search && folders.isError && 'folders',
			search && tags.isError && 'tags'
		]
			.filter(Boolean)
			.join(', ')
	};
}
