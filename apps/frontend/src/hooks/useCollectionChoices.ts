import { openAPIClient } from '@/lib/openAPIClient';
import { infiniteQueryOptions, useInfiniteQuery, useQueries, useQueryClient } from '@tanstack/react-query';
import { useDebounceValue } from 'usehooks-ts';

export type CollectionChoice = { uuid: string; name: string };
type Kind = 'folders' | 'tags';

function choicePages(kind: Kind, term: string) {
	return infiniteQueryOptions({
		queryKey: ['library', 'membership-choices', kind, term],
		initialPageParam: 0,
		queryFn: async ({ signal, pageParam: offset }) => {
			const { data, error } = await openAPIClient.GET(kind === 'folders' ? '/api/v1/folders' : '/api/v1/tags', {
				params: { query: { limit: 100, offset, query: term || undefined } },
				signal
			});
			if (error || !data) throw new Error(error?.message ?? `Unable to load ${kind}.`);
			const next = offset + data.results.length;
			if (next === offset && next < data.count) throw new Error(`Unable to load more ${kind}.`);
			return {
				items: data.results.map(({ uuid, name }) => ({ uuid, name })),
				next: next < data.count ? next : undefined
			};
		},
		getNextPageParam: page => page.next
	});
}

export function useCollectionChoices(kind: Kind, input: string) {
	const base = useInfiniteQuery(choicePages(kind, ''));
	const term = base.hasNextPage ? input.trim() : '';
	const [search] = useDebounceValue(term, 250);
	const searching = Boolean(term && search === term);
	const matches = useInfiniteQuery({ ...choicePages(kind, search), enabled: searching });
	const query = searching ? matches : base;
	const items = new Map<string, CollectionChoice>();
	for (const page of query.data?.pages ?? []) for (const item of page.items) items.set(item.uuid, item);
	return { query, items: [...items.values()], waiting: !!term && !searching };
}

// URL filters and entity pickers can reference choices outside the current page.
export function useSelectedChoices(kind: Kind, ids: string[]) {
	const client = useQueryClient();
	const base = useInfiniteQuery(choicePages(kind, ''));
	const known = new Map(base.data?.pages.flatMap(page => page.items.map(item => [item.uuid, item] as const)));
	const missing = [...new Set(ids)].filter(id => !known.has(id));
	const labels = useQueries({
		queries: missing.map(uuid => ({
			enabled: !base.isPending,
			queryKey: ['library', 'membership-choices', kind, 'selected', uuid],
			queryFn: async ({ signal }: { signal: AbortSignal }) => {
				const { data, error } = await openAPIClient.GET(
					kind === 'folders' ? '/api/v1/folders/{uuid}' : '/api/v1/tags/{uuid}',
					{ params: { path: { uuid } }, signal }
				);
				if (error || !data) throw new Error(error?.message ?? 'Unable to load collection.');
				return { uuid, name: data.name };
			}
		}))
	});
	for (const label of labels) if (label.data) known.set(label.data.uuid, label.data);
	return {
		selected: ids.map(uuid => known.get(uuid) ?? { uuid, name: uuid }),
		remember: (choice: CollectionChoice) =>
			client.setQueryData(['library', 'membership-choices', kind, 'selected', choice.uuid], choice)
	};
}
