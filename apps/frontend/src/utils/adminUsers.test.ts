import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { paths } from '@/utils/openapiSchema';
import createClient from 'openapi-fetch';
import { loadAdminUsers, roleMembers, userStorageSummary } from './adminUsers';

function user(
	index: number
): paths['/api/v1/users']['get']['responses']['200']['content']['application/json']['results'][number] {
	return {
		uuid: `user-${index}`,
		username: `member-${index}`,
		banned: index % 2 === 0,
		createdAt: '2026-10-01T00:00:00Z',
		updatedAt: '2026-10-01T00:00:00Z',
		storageQuota: 10_000_000_000,
		storageQuotaUsed: index * 1_000_000,
		filesCount: index,
		roles: [{ uuid: 'role', name: 'user' }]
	};
}

test('member lists include enabled and disabled users across every API page', async () => {
	const users = Array.from({ length: 205 }, (_, index) => user(index));
	users[0]!.roles.push({ uuid: 'admin', name: 'admin' });
	users[1]!.roles = [];
	const offsets: number[] = [];
	const controller = new AbortController();
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			const params = new URL(request.url).searchParams;
			const offset = Number(params.get('offset'));
			assert.equal(params.get('limit'), '100');
			offsets.push(offset);
			return Response.json({ count: users.length, results: users.slice(offset, offset + 100) });
		}
	});
	const result = await loadAdminUsers(controller.signal, client);
	assert.deepEqual(offsets, [0, 100, 200]);
	assert.equal(result.count, 205);
	assert.deepEqual(result.results, users);
	assert.equal(result.results[204]?.storageQuotaUsed, 204_000_000);
	assert.equal(result.results[204]?.filesCount, 204);
	const members = roleMembers(result.results);
	assert.equal(members.get('role')?.length, 204);
	assert.equal(members.get('admin')?.length, 1);
	assert.equal(members.get('admin')?.[0]?.banned, true);
	assert.ok(members.get('role')?.some(member => member.uuid === 'user-204'));
	assert.ok(members.get('role')?.some(member => !member.banned));
	assert.equal(members.get('empty'), undefined);
});

test('user storage distinguishes available space, unlimited quotas, zero quotas, and over-quota accounts', () => {
	assert.deepEqual(
		userStorageSummary({ storageQuota: 10_000_000_000, storageQuotaUsed: 2_500_000_000, filesCount: 1 }),
		{
			unlimited: false,
			available: 7_500_000_000,
			overQuota: 0,
			percentage: 25
		}
	);
	assert.deepEqual(userStorageSummary({ storageQuota: -1, storageQuotaUsed: 5_000_000_000_000, filesCount: 100 }), {
		unlimited: true,
		available: null,
		overQuota: 0,
		percentage: null
	});
	assert.deepEqual(userStorageSummary({ storageQuota: 1_000, storageQuotaUsed: 1_500, filesCount: 2 }), {
		unlimited: false,
		available: 0,
		overQuota: 500,
		percentage: 100
	});
	assert.deepEqual(userStorageSummary({ storageQuota: 0, storageQuotaUsed: 0, filesCount: 0 }), {
		unlimited: false,
		available: 0,
		overQuota: 0,
		percentage: null
	});
	assert.deepEqual(userStorageSummary({ storageQuota: 0, storageQuotaUsed: 1_500, filesCount: 2 }), {
		unlimited: false,
		available: 0,
		overQuota: 1_500,
		percentage: null
	});
});

test('user pagination reports failures and incomplete lists instead of misleading member totals', async () => {
	for (const response of [
		Response.json({ message: 'Forbidden' }, { status: 403 }),
		Response.json({ count: 10, results: [] })
	]) {
		const client = createClient<paths>({ baseUrl: 'https://fixture.test', fetch: async () => response });
		await assert.rejects(loadAdminUsers(undefined, client));
	}
});

test('user pagination stops before fetching another page when cancelled', async () => {
	const controller = new AbortController();
	let requests = 0;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () => {
			requests++;
			controller.abort();
			return Response.json({ count: 2, results: [user(0)] });
		}
	});
	await assert.rejects(loadAdminUsers(controller.signal, client), { name: 'AbortError' });
	assert.equal(requests, 1);
});
