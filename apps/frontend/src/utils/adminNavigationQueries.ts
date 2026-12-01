import { getLibraryClient } from '@/lib/libraryClient';
import { requireSuccess } from '@/utils/account';
import { loadAdminUsers } from '@/utils/adminUsers';
import { queryOptions } from '@tanstack/react-query';

export function usersQueryOptions(owner: string) {
	return queryOptions({
		queryKey: ['admin', 'users', owner],
		queryFn: ({ signal }) => loadAdminUsers(signal, getLibraryClient())
	});
}

export function userQueryOptions(owner: string, uuid: string) {
	return queryOptions({
		queryKey: ['admin', 'user', owner, uuid],
		queryFn: async ({ signal }) =>
			requireSuccess(
				await getLibraryClient().GET('/api/v1/users/{uuid}', { params: { path: { uuid } }, signal })
			),
		retry: false
	});
}

export function userAccessQueryOptions(owner: string, uuid: string) {
	return queryOptions({
		queryKey: ['admin', 'user-access', owner, uuid],
		queryFn: async ({ signal }) =>
			requireSuccess(
				await getLibraryClient().GET('/api/v1/users/{uuid}/roles', { params: { path: { uuid } }, signal })
			),
		retry: false
	});
}

export function userActivityQueryOptions(owner: string, uuid: string) {
	return queryOptions({
		queryKey: ['admin', 'user-activity', owner, uuid],
		queryFn: async ({ signal }) =>
			requireSuccess(
				await getLibraryClient().GET('/api/v1/audit-logs', {
					params: { query: { actorUuid: uuid, limit: 5, offset: 0 } },
					signal
				})
			),
		retry: false,
		gcTime: 0
	});
}

export function bansQueryOptions(owner: string) {
	return queryOptions({
		queryKey: ['admin', 'bans', owner],
		queryFn: async ({ signal }) => {
			const { data, error } = await getLibraryClient().GET('/api/v1/ip-bans', { signal });
			if (error || !data) throw new Error(error?.message ?? 'Unable to load IP bans.');
			return data;
		}
	});
}

export function banFilesQueryOptions(owner: string, uuid: string) {
	return queryOptions({
		queryKey: ['library', 'ban-files', owner, uuid],
		queryFn: async ({ signal }) => {
			const client = getLibraryClient();
			const [ban, files] = await Promise.all([
				client.GET('/api/v1/ip-bans/{uuid}', { params: { path: { uuid } }, signal }),
				client.GET('/api/v1/ip-bans/{uuid}/files', {
					params: { path: { uuid }, query: { limit: 1_000 } },
					signal
				})
			]);
			if (ban.error || !ban.data) throw new Error(ban.error?.message ?? 'Unable to load ban.');
			if (files.error || !files.data) throw new Error(files.error?.message ?? 'Unable to load files.');
			return { ipBanData: ban.data, files: files.data };
		}
	});
}
