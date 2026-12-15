import type { LibraryCommand } from '@/actions/library';
import type { QueryClient, QueryKey } from '@tanstack/react-query';

/** Membership edits change metadata and search results, not route identity or file contents. */
export function membershipRefreshPredicate(command: LibraryCommand): ((key: QueryKey) => boolean) | undefined {
	const files = new Set<string>();
	const kinds = new Set<'folders' | 'tags'>();
	switch (command.operation) {
		case 'membership':
			for (const uuid of command.files) files.add(uuid);
			kinds.add(command.kind);
			break;
		case 'membership-batch':
			for (const change of command.changes) {
				for (const uuid of change.files) files.add(uuid);
				kinds.add(change.kind);
			}
			break;
		case 'tag-create-and-attach':
			files.add(command.uuid);
			kinds.add('tags');
			break;
		default:
			return undefined;
	}

	return key => {
		if (key[0] !== 'library') return false;
		switch (key[1]) {
			case 'file':
				return typeof key[2] === 'string' && files.has(key[2]);
			case 'memberships':
				return Array.isArray(key[2]) && key[2].some(uuid => typeof uuid === 'string' && files.has(uuid));
			case 'folders':
			case 'tags':
				return kinds.has(key[1]);
			case 'membership-choices':
				return command.operation === 'tag-create-and-attach' && key[2] === 'tags';
			case 'overview':
			case 'folder':
			case 'tag':
			case 'files':
			case 'admin-files':
			case 'picker':
				// Refresh every cached search: a changed file can enter a previously empty result.
				return true;
			case 'public-folder':
			case 'public-files':
				return kinds.has('folders');
			default:
				return false;
		}
	};
}

// The dialog reconciles its own snapshot once on failure and closes on success.
export function refreshMembershipBatch(client: QueryClient, matches: (key: QueryKey) => boolean) {
	return Promise.all([
		client.invalidateQueries({
			predicate: query => query.queryKey[1] === 'memberships' && matches(query.queryKey),
			refetchType: 'none'
		}),
		client.invalidateQueries({ predicate: query => query.queryKey[1] !== 'memberships' && matches(query.queryKey) })
	]);
}
