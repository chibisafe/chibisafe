import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createQueryClient } from '@/lib/queryClient';
import { QueryObserver, dehydrate, hashKey, hydrate } from '@tanstack/react-query';
import { membershipRefreshPredicate } from './membershipRefresh';
import { collectionQueryOptions, filesQueryOptions, overviewQueryOptions } from './navigationQueries';
import { viewerQueryOptions } from './viewerQuery';

const empty = { count: 0, results: [] };

test('file preloading and the visible browser use the same cache entry, with pagination and identity isolation', () => {
	const preload = filesQueryOptions('alice', { scope: { kind: 'personal' }, sort: 'newest' });
	const page = filesQueryOptions('alice', {
		scope: { kind: 'personal' },
		sort: 'newest',
		query: undefined,
		folderUuid: undefined,
		scopeTagUuid: undefined,
		tagUuids: undefined
	});
	assert.equal(hashKey(preload.queryKey), hashKey(page.queryKey));
	assert.notEqual(
		hashKey(preload.queryKey),
		hashKey(filesQueryOptions('bob', { scope: { kind: 'personal' }, sort: 'newest' }).queryKey)
	);
	assert.notEqual(
		hashKey(preload.queryKey),
		hashKey(filesQueryOptions('alice', { scope: { kind: 'personal' }, sort: 'newest' }, 1).queryKey)
	);
	assert.notEqual(
		hashKey(collectionQueryOptions('alice', 'folders').queryKey),
		hashKey(collectionQueryOptions('alice', 'tags').queryKey)
	);
	assert.notEqual(
		hashKey(collectionQueryOptions('alice', 'folders').queryKey),
		hashKey(collectionQueryOptions('bob', 'folders').queryKey)
	);
});

test('SSR cache hydrates into the browser without another request and never enters a different server request', async () => {
	const server = createQueryClient();
	const browser = createQueryClient();
	const otherRequest = createQueryClient();
	let requests = 0;
	const options = {
		...filesQueryOptions('alice', { scope: { kind: 'personal' }, sort: 'newest' }),
		queryFn: async () => {
			requests++;
			return empty;
		}
	};
	try {
		await server.fetchQuery(options);
		hydrate(browser, JSON.parse(JSON.stringify(dehydrate(server))));
		assert.deepEqual(await browser.fetchQuery(options), empty);
		assert.equal(requests, 1);
		assert.equal(otherRequest.getQueryData(options.queryKey), undefined);
		assert.equal(
			browser.getQueryData(filesQueryOptions('bob', { scope: { kind: 'personal' }, sort: 'newest' }).queryKey),
			undefined
		);
	} finally {
		server.clear();
		browser.clear();
		otherRequest.clear();
	}
});

test('prefetch joins the component request and returning to the page reuses its response', async () => {
	const client = createQueryClient();
	let requests = 0;
	let resolve: (value: typeof empty) => void = () => {};
	const response = new Promise<typeof empty>(done => {
		resolve = done;
	});
	const options = {
		...filesQueryOptions('alice', { scope: { kind: 'personal' }, sort: 'newest' }),
		queryFn: () => {
			requests++;
			return response;
		}
	};
	try {
		const preload = client.prefetchQuery(options);
		const navigation = client.fetchQuery(options);
		resolve(empty);
		await Promise.all([preload, navigation]);
		await client.fetchQuery(options);
		assert.equal(requests, 1);
	} finally {
		client.clear();
	}
});

test('membership edits refresh the cached overview without blanking its current data', async () => {
	const client = createQueryClient();
	let count = 1;
	const options = {
		...overviewQueryOptions('alice'),
		queryFn: async () => ({ files: empty, folders: { count, results: [] }, tags: empty })
	};
	const observer = new QueryObserver(client, options);
	const unsubscribe = observer.subscribe(() => {});
	try {
		await client.fetchQuery(options);
		count = 2;
		const predicate = membershipRefreshPredicate({
			operation: 'membership',
			kind: 'folders',
			action: 'add',
			files: ['file'],
			targets: ['folder']
		});
		assert.ok(predicate);
		const refresh = client.invalidateQueries({ predicate: query => predicate(query.queryKey) });
		assert.equal(observer.getCurrentResult().isPending, false);
		assert.equal(observer.getCurrentResult().data?.folders.count, 1);
		await refresh;
		assert.equal(observer.getCurrentResult().data?.folders.count, 2);
	} finally {
		unsubscribe();
		client.clear();
	}
});

test('viewer reuse is bounded and explicit invalidation rechecks authentication without retries', async () => {
	const client = createQueryClient();
	let requests = 0;
	let fail = false;
	const options = {
		...viewerQueryOptions(),
		queryFn: async () => {
			requests++;
			if (fail) throw new Error('Unavailable');
			return null;
		}
	};
	try {
		await client.fetchQuery(options);
		await client.fetchQuery(options);
		assert.equal(requests, 1);
		assert.equal(options.staleTime, 30_000);
		client.setQueryData(options.queryKey, null, { updatedAt: Date.now() - 31_000 });
		await client.fetchQuery(options);
		assert.equal(requests, 2);
		await client.invalidateQueries({ queryKey: options.queryKey });
		fail = true;
		await assert.rejects(client.fetchQuery(options), /Unavailable/);
		assert.equal(requests, 3);
	} finally {
		client.clear();
	}
});
