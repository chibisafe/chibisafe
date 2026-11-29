import { openAPIClient } from '@/lib/openAPIClient';
import { useQuery } from '@tanstack/react-query';

export type CollectionChoice = { uuid: string; name: string };

export function useCollectionChoices(kind: 'folders' | 'tags', enabled = true) {
	return useQuery({
		enabled,
		queryKey: ['library', 'membership-choices', kind],
		queryFn: async ({ signal }) => {
			const items = new Map<string, CollectionChoice>();
			let offset = 0;
			// The collection endpoints only support pagination. Fetch every page before filtering choices locally.
			for (;;) {
				const { data, error } = await openAPIClient.GET(
					kind === 'folders' ? '/api/v1/folders' : '/api/v1/tags',
					{ params: { query: { limit: 100, offset } }, signal }
				);
				if (error || !data) throw new Error(error?.message ?? `Unable to load ${kind}.`);
				const previousSize = items.size;
				for (const item of data.results) items.set(item.uuid, item);
				offset += data.results.length;
				if (offset >= data.count) return [...items.values()];
				if (!data.results.length || items.size === previousSize)
					throw new Error(`Unable to load all ${kind}. Please retry.`);
			}
		}
	});
}
