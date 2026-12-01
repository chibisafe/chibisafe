import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { paths } from '@/utils/openapiSchema';
import createClient from 'openapi-fetch';
import { type MembershipFile, type MembershipIntent, getMembershipChanges } from './membershipChanges';
import { applyMembershipChanges } from './membershipMutations';

test('membership saves preserve target/file pairs and chunk at the backend limit', async () => {
	const bodies: unknown[] = [];
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			bodies.push(await request.json());
			return Response.json({ results: [] });
		}
	});
	const files = Array.from({ length: 201 }, (_, index) => `${index}`);
	assert.equal(
		(
			await applyMembershipChanges(client, [
				{ kind: 'folders', target: 'hello', action: 'remove', files: ['a', 'b'] },
				{ kind: 'folders', target: 'goodbye', action: 'add', files }
			])
		).ok,
		true
	);
	assert.deepEqual(bodies, [
		{ targetType: 'folder', operation: 'remove', targetUuids: ['hello'], fileUuids: ['a', 'b'] },
		{ targetType: 'folder', operation: 'add', targetUuids: ['goodbye'], fileUuids: files.slice(0, 200) },
		{ targetType: 'folder', operation: 'add', targetUuids: ['goodbye'], fileUuids: ['200'] }
	]);
});

test('partial failures retain target and file context while other targets still save', async () => {
	let calls = 0;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async () => {
			calls++;
			return calls === 1
				? Response.json({
						results: [
							{
								targetUuid: 'hello',
								succeededFileUuids: ['a'],
								failed: [{ fileUuid: 'b', code: 'FILE_FORBIDDEN' }]
							}
						]
					})
				: Response.json({ results: [] });
		}
	});
	const result = await applyMembershipChanges(client, [
		{ kind: 'folders', target: 'hello', action: 'add', files: ['a', 'b'] },
		{ kind: 'folders', target: 'goodbye', action: 'remove', files: ['c'] }
	]);
	assert.equal(result.ok, false);
	assert.match(result.message, /hello \/ b: FILE_FORBIDDEN/);
	assert.equal(calls, 2);
});

test('concurrent edits already matching the requested state are successful', async () => {
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			const body = (await request.json()) as { operation: string };
			return Response.json({
				results: [
					{
						targetUuid: 'target',
						failed: [
							{ fileUuid: 'file', code: body.operation === 'add' ? 'ALREADY_ATTACHED' : 'NOT_ATTACHED' }
						]
					}
				]
			});
		}
	});
	for (const action of ['add', 'remove'] as const) {
		assert.equal(
			(await applyMembershipChanges(client, [{ kind: 'tags', target: 'target', action, files: ['file'] }])).ok,
			true
		);
	}
});

test('a combined save preserves successful folders and retries only failed tags', async () => {
	const collection = { uuid: 'shared-id', name: 'Same name' };
	const files: MembershipFile[] = [{ uuid: 'file', folders: [], tags: [] }];
	const intents = new Map<string, MembershipIntent>([[collection.uuid, { collection, action: 'add' }]]);
	const requests: string[] = [];
	let rejectTag = true;
	const client = createClient<paths>({
		baseUrl: 'https://fixture.test',
		fetch: async request => {
			const body = (await request.json()) as { targetType: 'folder' | 'tag' };
			requests.push(body.targetType);
			const failed = body.targetType === 'tag' && rejectTag;
			if (!failed) files[0][body.targetType === 'folder' ? 'folders' : 'tags'] = [collection];
			return Response.json({
				results: [
					{
						targetUuid: collection.uuid,
						succeededFileUuids: failed ? [] : ['file'],
						failed: failed ? [{ fileUuid: 'file', code: 'TARGET_FORBIDDEN' }] : []
					}
				]
			});
		}
	});
	const pending = () =>
		(['folders', 'tags'] as const).flatMap(kind =>
			getMembershipChanges(files, kind, intents).map(change => ({
				kind,
				target: change.collection.uuid,
				action: change.action,
				files: change.files
			}))
		);
	const result = await applyMembershipChanges(client, pending());
	assert.equal(result.ok, false);
	assert.match(result.message, /tags \/ shared-id \/ file: TARGET_FORBIDDEN/);
	assert.deepEqual(requests, ['folder', 'tag']);
	assert.deepEqual(
		pending().map(change => change.kind),
		['tags']
	);
	rejectTag = false;
	assert.equal((await applyMembershipChanges(client, pending())).ok, true);
	assert.deepEqual(requests, ['folder', 'tag', 'tag']);
	assert.deepEqual(pending(), []);
});
