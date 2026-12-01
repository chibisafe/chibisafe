import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import { eq } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-collections-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let folders: typeof import('@/db/schema/folders.ts');
let tags: typeof import('@/db/schema/tags.ts');
let files: (typeof import('@/db/schema/files.ts'))['files'];
let ownerId: number;
let otherId: number;
let cookieValue: string;
let fileId: number;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	folders = await import('@/db/schema/folders.ts');
	tags = await import('@/db/schema/tags.ts');
	({ files } = await import('@/db/schema/files.ts'));
	const { users } = await import('@/db/schema/users.ts');
	ownerId = db.insert(users).values({ uuid: 'owner', username: 'owner', password: 'hash' }).returning().get()!.id;
	otherId = db.insert(users).values({ uuid: 'other', username: 'other', password: 'hash' }).returning().get()!.id;
	const { assignAppRoleToUser, ensureDefaultAppRole } = await import('@/services/role.ts');
	const role = await ensureDefaultAppRole();
	const { roles } = await import('@/db/schema/roles.ts');
	db.update(roles).set({ storage_quota: -1 }).where(eq(roles.id, role.id)).run();
	assignAppRoleToUser(ownerId, role.id);
	fileId = db
		.insert(files)
		.values({
			uuid: 'preserved-file',
			user_id: ownerId,
			identifier: 'preserved-file',
			filename: 'preserved-file.txt',
			path: 'preserved-file.txt',
		})
		.returning()
		.get()!.id;
	const { createSession } = await import('@/services/session.ts');
	cookieValue = `${SESSION_COOKIE_NAME}=${createSession(ownerId, null, null)!.token}`;
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	app.setErrorHandler((error, _request, reply) => {
		const failure = error as { statusCode?: number; message: string };
		return reply.status(failure.statusCode ?? 500).send({ message: failure.message });
	});
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	for (const route of await Promise.all([
		import('@/routes/v1/folders.ts'),
		import('@/routes/v1/folders/root.ts'),
		import('@/routes/v1/folders/bulkDelete.ts'),
		import('@/routes/v1/tags/root.ts'),
		import('@/routes/v1/tags.ts'),
		import('@/routes/v1/tags/bulkDelete.ts'),
		import('@/routes/v1/fileMemberships.ts'),
	]))
		await app.register(route.default);
	await app.ready();
});

afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});

const request = (method: 'PATCH' | 'DELETE' | 'POST', url: string, payload?: object) =>
	app.inject({ method, url, payload, headers: { cookie: cookieValue } });
function folder(uuid: string, userId = ownerId) {
	const row = db.insert(folders.folders).values({ uuid, name: uuid, user_id: userId }).returning().get()!;
	db.insert(folders.usersToFolders).values({ folder_id: row.id, user_id: ownerId }).run();
	db.insert(folders.filesToFolders).values({ folder_id: row.id, file_id: fileId }).run();
	return row;
}
function tag(uuid: string, userId = ownerId) {
	const row = db.insert(tags.tags).values({ uuid, name: uuid, user_id: userId }).returning().get()!;
	db.insert(tags.filesToTags).values({ tag_id: row.id, file_id: fileId }).run();
	return row;
}

test.each(['folder', 'tag'] as const)(
	'%s recently updated sorting accounts for creation, edits, uploads, and membership changes before pagination',
	async (kind) => {
		const table = kind === 'folder' ? folders.folders : tags.tags;
		const prefix = `activity-${kind}`;
		const rows = db
			.insert(table)
			.values([
				{ uuid: `${prefix}-old`, name: `${prefix}-old`, user_id: ownerId, created_at: new Date('2018-01-01') },
				{ uuid: `${prefix}-new`, name: `${prefix}-new`, user_id: ownerId, created_at: new Date('2021-01-01') },
				{
					uuid: `${prefix}-edited`,
					name: `${prefix}-edited`,
					user_id: ownerId,
					created_at: new Date('2019-01-01'),
					updated_at: new Date('2022-01-01'),
				},
			])
			.returning()
			.all();
		if (kind === 'folder')
			db.insert(folders.usersToFolders)
				.values(rows.map((row) => ({ folder_id: row.id, user_id: ownerId })))
				.run();
		const list = (offset = 0) =>
			app.inject({
				method: 'GET',
				url: `/api/v1/${kind}s?query=${prefix}&sort=updated&limit=1&offset=${offset}`,
				headers: { cookie: cookieValue },
			});
		const oldUuid = `${prefix}-old`;
		const readOld = () => db.select().from(table).where(eq(table.uuid, oldUuid)).get()!;
		const mutate = (operation: 'add' | 'remove') =>
			request('POST', '/api/v1/file-memberships', {
				targetType: kind,
				operation,
				targetUuids: [oldUuid],
				fileUuids: ['preserved-file'],
			});
		try {
			const defaultList = await app.inject({
				method: 'GET',
				url: `/api/v1/${kind}s?query=${prefix}&limit=1`,
				headers: { cookie: cookieValue },
			});
			expect(defaultList.statusCode, defaultList.body).toBe(200);
			expect(defaultList.json()).toMatchObject({ results: [{ uuid: `${prefix}-edited` }] });
			for (const [offset, suffix] of ['edited', 'new', 'old'].entries()) {
				const response = await list(offset);
				expect(response.statusCode, response.body).toBe(200);
				expect(response.json()).toMatchObject({ count: 3, results: [{ uuid: `${prefix}-${suffix}` }] });
			}
			expect((await mutate('add')).json()).toMatchObject({ results: [{ status: 'success' }] });
			expect((await list()).json()).toMatchObject({ results: [{ uuid: oldUuid, filesCount: 1 }] });
			const addedAt = readOld().updated_at;
			expect((await mutate('add')).json()).toMatchObject({
				results: [{ failed: [{ code: 'ALREADY_ATTACHED' }] }],
			});
			expect(readOld().updated_at).toEqual(addedAt);

			db.update(table)
				.set({ updated_at: new Date(0) })
				.where(eq(table.uuid, oldUuid))
				.run();
			expect((await mutate('remove')).json()).toMatchObject({ results: [{ status: 'success' }] });
			expect((await list()).json()).toMatchObject({ results: [{ uuid: oldUuid, filesCount: 0 }] });

			db.update(table)
				.set({ updated_at: new Date(0) })
				.where(eq(table.uuid, oldUuid))
				.run();
			const edited = await request('PATCH', `/api/v1/${kind}s/${oldUuid}`, { name: `${prefix}-renamed` });
			expect(edited.statusCode, edited.body).toBe(200);
			expect((await list()).json()).toMatchObject({ results: [{ uuid: oldUuid }] });

			db.update(table)
				.set({ updated_at: new Date(0) })
				.where(eq(table.uuid, oldUuid))
				.run();
			const { insertFile } = await import('@/util/processFile.ts');
			const uploaded = insertFile({
				userId: ownerId,
				folderId: kind === 'folder' ? readOld().id : undefined,
				tagId: kind === 'tag' ? readOld().id : undefined,
				uuid: `${prefix}-upload`,
				identifier: `${prefix}-upload`,
				filename: `${prefix}-upload.png`,
				fileType: { ext: 'png', mime: 'image/png' },
				fileSize: 1,
				hash: `${prefix}-upload`,
			});
			expect(uploaded).toBeDefined();
			expect((await list()).json()).toMatchObject({ results: [{ uuid: oldUuid, filesCount: 1 }] });
		} finally {
			for (const row of rows) db.delete(table).where(eq(table.id, row.id)).run();
			db.delete(files)
				.where(eq(files.uuid, `${prefix}-upload`))
				.run();
		}
	},
);

test.each(['folder', 'tag'] as const)('failed %s mutations preserve cache revisions', async (kind) => {
	const { getRevisionToken, getFolderRevisionKey, getTagRevisionKey, getViewerRevisionKey } =
		await import('@/util/cache.ts');
	const uuid = 'absent-collection';
	const resourceKey = kind === 'folder' ? getFolderRevisionKey : getTagRevisionKey;
	const revisions = () => getRevisionToken(resourceKey(ownerId, uuid), getViewerRevisionKey(ownerId));
	const before = await revisions();
	const mutation = await request('POST', '/api/v1/file-memberships', {
		targetType: kind,
		operation: 'add',
		targetUuids: [uuid],
		fileUuids: ['absent-file'],
	});
	expect(mutation.json()).toMatchObject({ results: [{ status: 'failed' }] });
	expect(await revisions()).toEqual(before);
	expect((await request('POST', `/api/v1/${kind}s/bulk-delete`, { uuids: [uuid] })).statusCode).toBe(204);
	expect(await revisions()).toEqual(before);
});

test('owners can edit and clear folder fields, while collaborators cannot edit or delete', async () => {
	folder('editable');
	const edited = await request('PATCH', '/api/v1/folders/editable', {
		name: 'Renamed',
		description: 'Description',
		isNSFW: true,
	});
	expect(edited.statusCode, edited.body).toBe(200);
	expect(edited.json()).toMatchObject({ name: 'Renamed', description: 'Description', isNSFW: true, isOwner: true });
	const cleared = await request('PATCH', '/api/v1/folders/editable', { description: null, isNSFW: false });
	expect(cleared.json()).toMatchObject({ description: null, isNSFW: false });
	folder('shared', otherId);
	expect((await request('PATCH', '/api/v1/folders/shared', { name: 'No' })).statusCode).toBe(404);
	expect((await request('DELETE', '/api/v1/folders/shared')).statusCode).toBe(404);
});

test('a duplicate folder name produces an actionable validation error', async () => {
	folder('duplicate-one');
	folder('duplicate-two');
	const response = await request('PATCH', '/api/v1/folders/duplicate-two', { name: 'duplicate-one' });
	expect(response.statusCode, response.body).toBe(400);
	expect(response.json()).toEqual({ message: 'A folder with this name already exists.' });
});

test('single and bulk folder deletion remove shares and memberships, preserve files, and respect ownership', async () => {
	const single = folder('single-folder');
	db.insert(folders.folderShare).values({ uuid: 'share', identifier: 'share', folder_id: single.id }).run();
	expect((await request('DELETE', '/api/v1/folders/single-folder')).statusCode).toBe(204);
	expect(db.select().from(folders.folderShare).all()).toHaveLength(0);
	expect(
		db.select().from(folders.filesToFolders).where(eq(folders.filesToFolders.folder_id, single.id)).all(),
	).toHaveLength(0);
	folder('bulk-one');
	folder('bulk-two');
	folder('foreign-folder', otherId);
	expect(
		(await request('POST', '/api/v1/folders/bulk-delete', { uuids: ['bulk-one', 'bulk-two', 'foreign-folder'] }))
			.statusCode,
	).toBe(204);
	const remaining = db
		.select()
		.from(folders.folders)
		.all()
		.map((row) => row.uuid);
	expect(remaining).toContain('foreign-folder');
	expect(remaining).not.toContain('bulk-one');
	expect(remaining).not.toContain('bulk-two');
	expect(db.select().from(files).where(eq(files.id, fileId)).get()).toBeDefined();
});

test('deleting parent tags preserves child tags and files, and bulk deletion respects ownership', async () => {
	const parent = tag('parent');
	const child = tag('child');
	db.insert(tags.tagsToTags).values({ parent_tag_id: parent.id, child_tag_id: child.id }).run();
	expect((await request('DELETE', '/api/v1/tags/parent')).statusCode).toBe(204);
	expect(db.select().from(tags.tags).where(eq(tags.tags.id, child.id)).get()).toBeDefined();
	expect(db.select().from(tags.tagsToTags).all()).toHaveLength(0);
	tag('tag-one');
	tag('tag-two');
	tag('foreign-tag', otherId);
	expect(
		(await request('POST', '/api/v1/tags/bulk-delete', { uuids: ['tag-one', 'tag-two', 'foreign-tag'] })).statusCode,
	).toBe(204);
	const remaining = db
		.select()
		.from(tags.tags)
		.all()
		.map((row) => row.uuid);
	expect(remaining).toContain('foreign-tag');
	expect(remaining).not.toContain('tag-one');
	expect(remaining).not.toContain('tag-two');
	expect(db.select().from(files).where(eq(files.id, fileId)).get()).toBeDefined();
});

test('parent choices search and paginate beyond 1,000 tags without offering descendants', async () => {
	const root = tag('picker-root');
	const child = tag('picker-child');
	const grandchild = tag('picker-grandchild');
	db.insert(tags.tagsToTags)
		.values([
			{ parent_tag_id: root.id, child_tag_id: child.id },
			{ parent_tag_id: child.id, child_tag_id: grandchild.id },
		])
		.run();
	db.transaction((tx) => {
		for (let i = 0; i < 1_005; i++)
			tx.insert(tags.tags)
				.values({ uuid: `choice-${i}`, name: `Choice ${String(i).padStart(4, '0')}`, user_id: ownerId })
				.run();
	});
	tag('picker-private', otherId);
	const get = (query: string) =>
		app.inject({ method: 'GET', url: `/api/v1/tags?${query}`, headers: { cookie: cookieValue } });
	const late = await get('query=Choice&sort=name-asc&limit=50&offset=1000');
	expect(late.statusCode, late.body).toBe(200);
	expect(late.json().count).toBe(1_005);
	expect(late.json().results.map((item: { uuid: string }) => item.uuid)).toEqual([
		'choice-1000',
		'choice-1001',
		'choice-1002',
		'choice-1003',
		'choice-1004',
	]);
	const found = await get('query=Choice%201004&parentFor=picker-root');
	expect(found.json().results.map((item: { uuid: string }) => item.uuid)).toEqual(['choice-1004']);
	const unfiltered = await get('query=picker-');
	expect(unfiltered.json().count).toBe(3);
	const eligible = await get('query=picker-&parentFor=picker-root');
	expect(eligible.statusCode, eligible.body).toBe(200);
	expect(eligible.json()).toMatchObject({ count: 0, results: [] });
	const otherRoot = await get('query=picker-&parentFor=picker-child');
	expect(otherRoot.json().results.map((item: { uuid: string }) => item.uuid)).toEqual(['picker-root']);
});
