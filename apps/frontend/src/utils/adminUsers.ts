import { openAPIClient } from '@/lib/openAPIClient';
import type { components, paths } from '@/utils/openapiSchema';

type User = components['schemas']['UserWithRoles'];
type UserList = paths['/api/v1/users']['get']['responses']['200']['content']['application/json'];

export type UserStorage = Pick<UserList['results'][number], 'storageQuota' | 'storageQuotaUsed' | 'filesCount'>;

export function userStorageSummary({ storageQuota, storageQuotaUsed }: UserStorage) {
	if (storageQuota < 0) return { unlimited: true, available: null, overQuota: 0, percentage: null };
	return {
		unlimited: false,
		available: Math.max(0, storageQuota - storageQuotaUsed),
		overQuota: Math.max(0, storageQuotaUsed - storageQuota),
		percentage: storageQuota === 0 ? null : Math.min(100, (storageQuotaUsed / storageQuota) * 100)
	};
}

export async function loadAdminUsers(signal?: AbortSignal, client = openAPIClient) {
	const results: UserList['results'] = [];
	let count = 0;
	do {
		signal?.throwIfAborted();
		const { data, error } = await client.GET('/api/v1/users', {
			params: { query: { limit: 100, offset: results.length } },
			signal
		});
		if (error || !data) throw new Error(error?.message ?? 'Unable to load users.');
		count = data.count;
		if (data.results.length === 0 && results.length < count)
			throw new Error('The user list is incomplete. Please try again.');
		results.push(...data.results);
	} while (results.length < count);
	return { count: results.length, results };
}

export function roleMembers(users: readonly User[]): ReadonlyMap<string, readonly User[]> {
	const members = new Map<string, User[]>();
	for (const user of users) {
		for (const role of user.roles) {
			const assigned = members.get(role.uuid) ?? [];
			assigned.push(user);
			members.set(role.uuid, assigned);
		}
	}
	for (const assigned of members.values()) assigned.sort((a, b) => a.username.localeCompare(b.username));
	return members;
}
