import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { paths } from '@/utils/openapiSchema';
import createClient from 'openapi-fetch';
import { type FileSearch, loadFileMemberships, searchFiles } from './libraryQueries';

test('search sends text, scopes, tags and sorting in JSON, with pagination in the URL', async () => {
	const requests: Request[] = [];
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			requests.push(request);
			return Response.json({ count: 0, results: [] });
		}
	});
	for (const scope of [{}, { folderUuid: 'folder' }, { scopeTagUuid: 'parent-tag' }]) {
		const body = {
			query: 'cat',
			tagUuids: ['filter-tag'],
			sort: 'name-desc' as const,
			type: 'image' as const,
			dateFrom: '2026-09-01',
			dateTo: '2026-09-26',
			...scope
		};
		assert.deepEqual(await searchFiles(body, { limit: 50, offset: 100 }, undefined, client), {
			count: 0,
			results: []
		});
		const request = requests.at(-1);
		assert.ok(request);
		assert.equal(request.method, 'POST');
		assert.equal(request.url, 'https://fixture.test/api/v1/search?limit=50&offset=100');
		assert.deepEqual(await request.json(), body);
	}
});

test('search surfaces backend errors instead of showing an empty result', async () => {
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () => Response.json({ message: 'Folder not available' }, { status: 404 })
	});
	await assert.rejects(searchFiles({ folderUuid: 'missing' }, { limit: 50, offset: 0 }, undefined, client), {
		message: 'Folder not available'
	});
});

test('membership lookup preserves every selected file and bounds concurrent detail requests', async () => {
	let active = 0;
	let peak = 0;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			active++;
			peak = Math.max(peak, active);
			await new Promise(resolve => setTimeout(resolve, 1));
			active--;
			const uuid = new URL(request.url).pathname.split('/').at(-1);
			return Response.json({
				uuid,
				folders: [{ uuid: 'folder', name: 'Folder' }],
				tags: [{ uuid: 'tag', name: 'Tag' }]
			});
		}
	});
	const ids = Array.from({ length: 11 }, (_, index) => `file-${index}`);
	const result = await loadFileMemberships(ids, undefined, client);
	assert.deepEqual(
		result.map(file => file.uuid),
		ids
	);
	assert.ok(result.every(file => file.folders[0].uuid === 'folder'));
	assert.ok(result.every(file => file.tags[0].uuid === 'tag'));
	assert.equal(peak, 4);
});

test('membership lookup stops before the next batch when cancelled', async () => {
	const controller = new AbortController();
	let requests = 0;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			requests++;
			if (requests === 4) controller.abort();
			return Response.json({ uuid: new URL(request.url).pathname.split('/').at(-1), folders: [] });
		}
	});
	await assert.rejects(loadFileMemberships(['a', 'b', 'c', 'd', 'e'], controller.signal, client), {
		name: 'AbortError'
	});
	assert.equal(requests, 4);
});

for (const scope of [
	{ kind: 'personal' },
	{ kind: 'all' },
	{ kind: 'uploader', uploaderUuid: 'uploader-uuid' }
] satisfies NonNullable<FileSearch['scope']>[]) {
	test(`search paginates ${scope.kind} scope with IP and combined filters without fetching other pages`, async () => {
		const requests: Request[] = [];
		const controller = new AbortController();
		const result = { count: 100_000, results: [{ uuid: 'file', isOwner: false, user: { uuid: 'uploader-uuid' } }] };
		const client = createClient<paths>({
			baseUrl: 'https://fixture.test',
			fetch: async request => {
				requests.push(request);
				return Response.json(result);
			}
		});
		const body: FileSearch = {
			scope,
			ip: '2001:db8::1',
			query: 'cat',
			type: 'image',
			dateFrom: '2026-09-01',
			dateTo: '2026-09-28',
			sort: 'largest'
		};
		assert.deepEqual(await searchFiles(body, { limit: 50, offset: 150 }, controller.signal, client), result);
		assert.equal(requests.length, 1);
		assert.equal(requests[0].url, 'https://fixture.test/api/v1/search?limit=50&offset=150');
		assert.deepEqual(await requests[0].json(), body);
		controller.abort();
		assert.equal(requests[0].signal.aborted, true);
	});
}

test('admin search exposes permission errors', async () => {
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () => Response.json({ message: 'Manage all files permission is required.' }, { status: 403 })
	});
	await assert.rejects(
		searchFiles({ scope: { kind: 'all' }, ip: '192.0.2.1' }, { limit: 50, offset: 0 }, undefined, client),
		{
			message: 'Manage all files permission is required.'
		}
	);
});
