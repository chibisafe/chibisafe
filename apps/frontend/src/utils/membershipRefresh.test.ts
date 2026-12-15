import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { membershipRefreshPredicate, refreshMembershipBatch } from './membershipRefresh';

const removeFolder = {
	operation: 'membership' as const,
	kind: 'folders' as const,
	action: 'remove' as const,
	targets: ['folder-a'],
	files: ['file-a']
};

test('folder edits refresh affected details and lists, leaving unrelated content and choices cached', () => {
	const matches = membershipRefreshPredicate(removeFolder);
	assert.ok(matches);
	for (const key of [
		['library', 'file', 'file-a'],
		['library', 'memberships', ['file-b', 'file-a']],
		['library', 'files', undefined, undefined, 123, '', 0, [], 'newest', {}],
		['library', 'files', 'folder-a'],
		['library', 'admin-files'],
		['library', 'picker', 'files'],
		['library', 'folders'],
		['library', 'public-folder'],
		['library', 'public-files']
	])
		assert.equal(matches(key), true, JSON.stringify(key));
	for (const key of [
		['library', 'file', 'file-b'],
		['library', 'memberships', ['file-b']],
		['library', 'file-text', 'file-a'],
		['library', 'membership-choices', 'folders'],
		['library', 'tags'],
		['library', 'shares', 'folder-a'],
		['library', 'collaborators', 'folder-a'],
		['account', 'storage']
	])
		assert.equal(matches(key), false, JSON.stringify(key));
});

test('mixed batches cover all changed files and collection kinds; tag creation also refreshes tag choices', () => {
	const batch = membershipRefreshPredicate({
		operation: 'membership-batch',
		changes: [
			{ kind: 'folders', target: 'folder-a', action: 'remove', files: ['file-a'] },
			{ kind: 'tags', target: 'tag-a', action: 'add', files: ['file-b'] }
		]
	});
	assert.ok(batch);
	assert.ok(batch(['library', 'file', 'file-a']));
	assert.ok(batch(['library', 'file', 'file-b']));
	assert.ok(batch(['library', 'tags']));
	assert.ok(batch(['library', 'folders']));
	const create = membershipRefreshPredicate({ operation: 'tag-create-and-attach', uuid: 'file-a', name: 'New' });
	assert.ok(create);
	assert.ok(create(['library', 'membership-choices', 'tags']));
	assert.ok(create(['library', 'file', 'file-a']));
	assert.equal(create(['library', 'folders']), false);
	assert.equal(create(['library', 'public-files']), false);
	assert.equal(membershipRefreshPredicate({ operation: 'files', action: 'delete', uuids: ['file-a'] }), undefined);
});

test('refresh keeps visible data during fetch and updates filtered counts, including empty cached results', async () => {
	const client = new QueryClient({
		defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, retry: false } }
	});
	const key = ['library', 'files', 'folder-a', undefined, 123, '', 0, [], 'newest', {}];
	const initial = { count: 1, results: [{ uuid: 'file-a' }] };
	client.setQueryData(key, initial);
	client.setQueryData(['library', 'files', undefined, 'tag-a'], { count: 0, results: [] });
	client.setQueryData(['library', 'file-text', 'file-a'], 'Keep decoded text');
	const response = Promise.withResolvers<typeof initial>();
	const observer = new QueryObserver(client, { queryKey: key, queryFn: () => response.promise });
	const unsubscribe = observer.subscribe(() => {});
	try {
		const matches = membershipRefreshPredicate(removeFolder);
		assert.ok(matches);
		const refresh = client.invalidateQueries({ predicate: query => matches(query.queryKey) });
		assert.deepEqual(observer.getCurrentResult().data, initial);
		assert.equal(observer.getCurrentResult().isPending, false);
		assert.equal(observer.getCurrentResult().isFetching, true);
		assert.equal(client.getQueryState(['library', 'files', undefined, 'tag-a'])?.isInvalidated, true);
		assert.equal(client.getQueryState(['library', 'file-text', 'file-a'])?.isInvalidated, false);
		response.resolve({ count: 0, results: [] });
		await refresh;
		assert.deepEqual(observer.getCurrentResult().data, { count: 0, results: [] });
		assert.equal(observer.getCurrentResult().isPending, false);
	} finally {
		unsubscribe();
		client.clear();
	}
});

test('bulk saves stale the active snapshot and leave a single reconciliation to the dialog', async () => {
	const client = new QueryClient();
	const files = Array.from({ length: 50 }, (_, i) => String(i));
	let reads = 0;
	const observer = new QueryObserver(client, {
		queryKey: ['library', 'memberships', files],
		queryFn: async () => {
			reads += files.length;
			return files;
		}
	});
	const off = observer.subscribe(() => {});
	try {
		await observer.refetch();
		const matches = membershipRefreshPredicate({
			operation: 'membership-batch',
			changes: [{ kind: 'tags', target: 't', action: 'add', files }]
		});
		assert.ok(matches);
		await refreshMembershipBatch(client, matches);
		assert.equal(reads, 50);
		assert.ok(client.getQueryState(['library', 'memberships', files])?.isInvalidated);
		await observer.refetch();
		assert.equal(reads, 100);
	} finally {
		off();
		client.clear();
	}
});
