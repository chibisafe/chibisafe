import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const storage = vi.hoisted(() => ({ removeDeletedFiles: vi.fn(async () => {}) }));
vi.mock('@/util/fileStorage.ts', () => storage);

describe('API query behavior', () => {
	const testDirectory = mkdtempSync(join(tmpdir(), 'files-api-query-'));
	let app: FastifyInstance;
	let db: (typeof import('@/db/db.ts'))['db'];
	let folders: (typeof import('@/db/schema/folders.ts'))['folders'];
	let files: (typeof import('@/db/schema/files.ts'))['files'];
	let users: (typeof import('@/db/schema/users.ts'))['users'];
	let firstFolderUuid: string;
	let sessionToken: string;
	let scopedApiKey: string;

	beforeAll(async () => {
		process.env.DATABASE_FILE = join(testDirectory, 'database.db');
		({ db } = await import('@/db/db.ts'));
		migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });

		({ users } = await import('@/db/schema/users.ts'));
		const { roles, rolesToUsers } = await import('@/db/schema/roles.ts');
		({ files } = await import('@/db/schema/files.ts'));
		({ folders } = await import('@/db/schema/folders.ts'));
		const { fileMetadata, quarantineFiles } = await import('@/db/schema/files.ts');
		const { filesToFolders, usersToFolders } = await import('@/db/schema/folders.ts');
		const now = new Date();
		const owner = db
			.insert(users)
			.values({ uuid: 'owner', username: 'owner', password: 'hash', created_at: now })
			.returning({ id: users.id })
			.get()!;
		const other = db
			.insert(users)
			.values({ uuid: 'other', username: 'other', password: 'hash', created_at: now })
			.returning({ id: users.id })
			.get()!;
		for (const [index, canManageUsers] of [true, false].entries()) {
			const role = db
				.insert(roles)
				.values({
					uuid: `role-${index}`,
					name: `Role ${index}`,
					storage_quota: index === 0 ? -1 : 500,
					can_manage_users: canManageUsers,
					can_manage_files: true,
					can_manage_roles: canManageUsers,
				})
				.returning({ id: roles.id })
				.get()!;
			db.insert(rolesToUsers).values({ role_id: role.id, user_id: owner.id }).run();
		}
		const fileRows = [
			{ uuid: 'shared-file', ownerId: owner.id, size: 13 },
			{ uuid: 'exclusive-file', ownerId: owner.id, size: 17 },
			{ uuid: 'other-file', ownerId: other.id, size: 19 },
		];
		const fileIds = new Map<string, number>();
		for (const file of fileRows) {
			const inserted = db
				.insert(files)
				.values({
					uuid: file.uuid,
					user_id: file.ownerId,
					identifier: file.uuid,
					filename: `${file.uuid}.png`,
					path: `uploads/${file.uuid}.png`,
					created_at: now,
				})
				.returning({ id: files.id })
				.get()!;
			fileIds.set(file.uuid, inserted.id);
			db.insert(fileMetadata)
				.values({
					file_id: inserted.id,
					uuid: `metadata-${file.uuid}`,
					original_filename: `${file.uuid}.png`,
					mime_type: 'image/png',
					size: file.size,
					hash: file.uuid,
				})
				.run();
		}
		const { tags, tagsToTags, filesToTags } = await import('@/db/schema/tags.ts');
		const childTag = db
			.insert(tags)
			.values({ uuid: 'child-tag', name: 'Child', user_id: owner.id, created_at: now })
			.returning({ id: tags.id })
			.get()!;
		const parentTag = db
			.insert(tags)
			.values({ uuid: 'parent-tag', name: 'Parent', user_id: owner.id, created_at: new Date(now.getTime() + 1_000) })
			.returning({ id: tags.id })
			.get()!;
		const otherTag = db
			.insert(tags)
			.values({ uuid: 'other-tag', name: 'Other', user_id: owner.id, created_at: new Date(now.getTime() - 1_000) })
			.returning({ id: tags.id })
			.get()!;
		db.insert(tagsToTags).values({ parent_tag_id: parentTag.id, child_tag_id: childTag.id }).run();
		db.insert(tagsToTags).values({ parent_tag_id: childTag.id, child_tag_id: parentTag.id }).run();
		db.insert(filesToTags)
			.values({ file_id: fileIds.get('shared-file'), tag_id: childTag.id })
			.run();
		db.insert(filesToTags)
			.values({ file_id: fileIds.get('exclusive-file'), tag_id: otherTag.id })
			.run();
		firstFolderUuid = 'folder-one';
		for (const folderUuid of [firstFolderUuid, 'folder-two']) {
			const folder = db
				.insert(folders)
				.values({ uuid: folderUuid, name: folderUuid, user_id: owner.id })
				.returning({ id: folders.id })
				.get()!;
			db.insert(usersToFolders).values({ user_id: owner.id, folder_id: folder.id }).run();
			db.insert(filesToFolders)
				.values({ file_id: fileIds.get('shared-file')!, folder_id: folder.id })
				.run();
			if (folderUuid === firstFolderUuid)
				db.insert(filesToFolders)
					.values({ file_id: fileIds.get('exclusive-file')!, folder_id: folder.id })
					.run();
		}
		const foreignFolder = db
			.insert(folders)
			.values({ uuid: 'other-folder', name: 'Other folder', user_id: other.id })
			.returning({ id: folders.id })
			.get()!;
		db.insert(usersToFolders).values({ user_id: other.id, folder_id: foreignFolder.id }).run();
		db.insert(quarantineFiles)
			.values({
				file_id: fileIds.get('exclusive-file'),
				uuid: 'quarantine-exclusive',
				identifier: 'quarantine-exclusive',
				filename: 'quarantine-exclusive.png',
				path: 'uploads/quarantine/quarantine-exclusive.png',
			})
			.run();

		const { createSession } = await import('@/services/session.ts');
		sessionToken = createSession(owner.id, null, null)!.token;
		const { createApiKey } = await import('@/services/apiKey.ts');
		scopedApiKey = createApiKey(owner.id, { permissions: JSON.stringify({ app: ['canUploadFiles'] }) }).plainText;
		const [
			{ default: filesRoute },
			{ default: usersRoute },
			{ default: folderPurgeRoute },
			{ default: rolesRoute },
			{ default: roleRootRoute },
			{ default: fileMembershipsRoute },
			{ default: tagsRoute },
			{ default: tagsRootRoute },
			{ default: filesBulkDeleteRoute },
			{ default: foldersRoute },
			{ default: userRolesRoute },
			{ default: meRoute },
			{ default: searchRoute },
		] = await Promise.all([
			import('@/routes/v1/files.ts'),
			import('@/routes/v1/users.ts'),
			import('@/routes/v1/folders/purge.ts'),
			import('@/routes/v1/roles.ts'),
			import('@/routes/v1/roles/root.ts'),
			import('@/routes/v1/fileMemberships.ts'),
			import('@/routes/v1/tags.ts'),
			import('@/routes/v1/tags/root.ts'),
			import('@/routes/v1/files/bulkDelete.ts'),
			import('@/routes/v1/folders.ts'),
			import('@/routes/v1/users/roles.ts'),
			import('@/routes/v1/users/me.ts'),
			import('@/routes/v1/search.ts'),
		]);
		app = fastify();
		app.setValidatorCompiler(validatorCompiler);
		app.setSerializerCompiler(serializerCompiler);
		app.setErrorHandler((error, _request, reply) => {
			const statusCode = error.statusCode ?? 500;
			return reply.status(statusCode).send({ message: error.message });
		});
		await app.register(cookie);
		await app.register(fastifyZodOpenApiPlugin);
		await app.register(filesRoute);
		await app.register(usersRoute);
		await app.register(folderPurgeRoute);
		await app.register(rolesRoute);
		await app.register(roleRootRoute);
		await app.register(fileMembershipsRoute);
		await app.register(tagsRoute);
		await app.register(tagsRootRoute);
		await app.register(filesBulkDeleteRoute);
		await app.register(foldersRoute);
		await app.register(userRolesRoute);
		await app.register(meRoute);
		await app.register(searchRoute);
		await app.ready();
	});

	afterAll(async () => {
		await app?.close();
		rmSync(testDirectory, { recursive: true, force: true });
		delete process.env.DATABASE_FILE;
	});

	const get = (url: string) =>
		app.inject({ method: 'GET', url, headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` } });

	test('parses false query flags as false and rejects invalid pagination', async () => {
		const ownFiles = await get('/api/v1/files?scope=personal');
		expect(ownFiles.statusCode).toBe(200);
		expect(ownFiles.json<{ count: number }>().count).toBe(2);
		expect((await get('/api/v1/files?limit=-1')).statusCode).toBe(400);
	});

	test('lists files by explicit scope', async () => {
		const all = await get('/api/v1/files?scope=all&limit=1&offset=0');
		expect(all.statusCode, all.body).toBe(200);
		expect(all.json()).toMatchObject({ count: 3, results: [{ uuid: 'other-file', user: { uuid: 'other' } }] });
		const uploader = await get('/api/v1/files?scope=uploader&uploaderUuid=other');
		expect(uploader.statusCode, uploader.body).toBe(200);
		expect(uploader.json()).toMatchObject({
			count: 1,
			user: { uuid: 'other' },
			results: [{ uuid: 'other-file', fileMetadata: { originalFilename: 'other-file.png' } }],
		});
		expect((await get('/api/v1/files?scope=uploader&uploaderUuid=missing')).statusCode).toBe(404);
		expect((await get('/api/v1/files?scope=uploader')).statusCode).toBe(400);
		expect((await get('/api/v1/files?scope=all&uploaderUuid=other')).statusCode).toBe(400);
		expect((await get('/api/v1/files?anonymous=true')).statusCode).toBe(400);
		expect((await get('/api/v1/files?admin=true')).statusCode).toBe(400);
		expect(
			(
				await app.inject({
					method: 'GET',
					url: '/api/v1/files?scope=all',
					headers: { 'x-api-key': scopedApiKey },
				})
			).statusCode,
		).toBe(403);
	});

	test('sorts the full matching file set before pagination', async () => {
		const alphabetical = await get('/api/v1/files?scope=all&sort=name-asc&limit=1&offset=1');
		expect(alphabetical.statusCode, alphabetical.body).toBe(200);
		expect(alphabetical.json()).toMatchObject({ count: 3, results: [{ uuid: 'other-file' }] });
		const largest = await get('/api/v1/files?scope=personal&sort=largest&limit=1');
		expect(largest.json()).toMatchObject({ count: 2, results: [{ uuid: 'exclusive-file' }] });
		const oldest = await get('/api/v1/files?scope=all&sort=oldest&limit=1');
		expect(oldest.json()).toMatchObject({ count: 3, results: [{ uuid: 'shared-file' }] });
		expect((await get('/api/v1/files?sort=invalid')).statusCode).toBe(400);
	});

	test('lists and searches uploads from an IP across owners, including anonymous and quarantined files', async () => {
		const { and, eq } = await import('drizzle-orm');
		const { fileMetadata } = await import('@/db/schema/files.ts');
		const { usersToFolders } = await import('@/db/schema/folders.ts');
		const { createSession } = await import('@/services/session.ts');
		const ip = '2001:db8::1';
		const previousIPs = new Map<number, string | null>();
		const otherId = db.select({ id: users.id }).from(users).where(eq(users.uuid, 'other')).get()!.id;
		const folderId = db.select({ id: folders.id }).from(folders).where(eq(folders.uuid, firstFolderUuid)).get()!.id;
		const otherCookie = `${SESSION_COOKIE_NAME}=${createSession(otherId, null, null)!.token}`;
		const anonymous = db
			.insert(files)
			.values({
				uuid: 'anonymous-ip-file',
				identifier: 'anonymous-ip-file',
				filename: 'anonymous-ip-file.png',
				path: 'uploads/anonymous-ip-file.png',
			})
			.returning({ id: files.id })
			.get()!;
		try {
			for (const uuid of ['shared-file', 'exclusive-file', 'other-file']) {
				const fileId = db.select({ id: files.id }).from(files).where(eq(files.uuid, uuid)).get()!.id;
				previousIPs.set(
					fileId,
					db.select({ ip: fileMetadata.ip }).from(fileMetadata).where(eq(fileMetadata.file_id, fileId)).get()!.ip,
				);
				db.update(fileMetadata)
					.set({ ip: uuid === 'shared-file' ? '2001:db8::2' : ip })
					.where(eq(fileMetadata.file_id, fileId))
					.run();
			}
			db.insert(fileMetadata)
				.values({
					file_id: anonymous.id,
					uuid: 'anonymous-ip-metadata',
					original_filename: 'anonymous-ip-file.png',
					size: 1,
					hash: 'anonymous-ip-file',
					ip,
				})
				.run();

			const first = await get(`/api/v1/files?scope=all&ip=${ip}&limit=2&offset=0`);
			const second = await get(`/api/v1/files?scope=all&ip=${ip}&limit=2&offset=2`);
			expect(first.statusCode, first.body).toBe(200);
			expect(second.statusCode, second.body).toBe(200);
			expect(first.json<{ count: number }>().count).toBe(3);
			expect(second.json<{ count: number }>().count).toBe(3);
			const results = [
				...first.json<{ results: { uuid: string; quarantineFile: unknown; user: { uuid: string } | null }[] }>()
					.results,
				...second.json<{ results: { uuid: string; quarantineFile: unknown; user: { uuid: string } | null }[] }>()
					.results,
			];
			expect(results.map((file) => file.uuid).sort()).toEqual(['anonymous-ip-file', 'exclusive-file', 'other-file']);
			expect(results.find((file) => file.uuid === 'exclusive-file')?.quarantineFile).toBeTruthy();
			expect(results.find((file) => file.uuid === 'anonymous-ip-file')?.user).toBeNull();
			expect(results.flatMap((file) => (file.user ? [file.user.uuid] : [])).sort()).toEqual(['other', 'owner']);
			expect((await get('/api/v1/files?scope=all&ip=2001:db8::9')).json<{ count: number }>().count).toBe(0);
			expect((await get('/api/v1/files?scope=all&ip=not-an-ip')).statusCode).toBe(400);
			expect((await get(`/api/v1/files?ip=${ip}`)).json()).toMatchObject({
				count: 1,
				results: [{ uuid: 'exclusive-file' }],
			});
			expect((await get(`/api/v1/files?scope=uploader&uploaderUuid=other&ip=${ip}`)).json()).toMatchObject({
				count: 1,
				results: [{ uuid: 'other-file' }],
			});
			const searchByIp = (
				payload: Record<string, unknown>,
				cookieValue = `${SESSION_COOKIE_NAME}=${sessionToken}`,
				offset = 1,
			) =>
				app.inject({
					method: 'POST',
					url: `/api/v1/search?limit=1&offset=${offset}`,
					headers: { cookie: cookieValue },
					payload,
				});
			const searched = await searchByIp({ scope: { kind: 'all' }, ip, sort: 'name-asc' });
			expect(searched.statusCode, searched.body).toBe(200);
			expect(searched.json()).toMatchObject({ count: 3, results: [{ uuid: 'exclusive-file' }] });
			expect((await searchByIp({ scope: { kind: 'all' }, ip, query: 'other' }, undefined, 0)).json()).toMatchObject({
				count: 1,
				results: [{ uuid: 'other-file' }],
			});
			expect((await searchByIp({ scope: { kind: 'all' }, ip: 'not-an-ip' })).statusCode).toBe(400);
			expect((await searchByIp({ ip }, undefined, 0)).json()).toMatchObject({
				count: 1,
				results: [{ uuid: 'exclusive-file' }],
			});
			expect(
				(await searchByIp({ scope: { kind: 'uploader', uploaderUuid: 'other' }, ip }, undefined, 0)).json(),
			).toMatchObject({ count: 1, results: [{ uuid: 'other-file' }] });
			expect((await searchByIp({ scope: { kind: 'all' }, ip }, otherCookie)).statusCode).toBe(403);
			expect(
				(
					await app.inject({
						method: 'GET',
						url: `/api/v1/files?ip=${ip}`,
						headers: { cookie: otherCookie },
					})
				).json(),
			).toMatchObject({ count: 1, results: [{ uuid: 'other-file' }] });
			expect((await searchByIp({ ip }, otherCookie, 0)).json()).toMatchObject({
				count: 1,
				results: [{ uuid: 'other-file' }],
			});
			db.insert(usersToFolders).values({ user_id: otherId, folder_id: folderId }).run();
			expect((await searchByIp({ folderUuid: firstFolderUuid, ip }, otherCookie, 0)).json()).toMatchObject({
				count: 0,
				results: [],
			});
			expect(
				(
					await app.inject({
						method: 'GET',
						url: `/api/v1/files?scope=all&ip=${ip}`,
						headers: { cookie: otherCookie },
					})
				).statusCode,
			).toBe(403);
		} finally {
			db.delete(usersToFolders)
				.where(and(eq(usersToFolders.user_id, otherId), eq(usersToFolders.folder_id, folderId)))
				.run();
			db.delete(files).where(eq(files.id, anonymous.id)).run();
			for (const [fileId, previousIP] of previousIPs)
				db.update(fileMetadata).set({ ip: previousIP }).where(eq(fileMetadata.file_id, fileId)).run();
		}
	});

	test('counts each file once for users with multiple roles', async () => {
		const response = await get('/api/v1/users');
		expect(response.statusCode).toBe(200);
		expect(
			response
				.json<{ results: { uuid: string; filesCount: number; storageQuotaUsed: number }[] }>()
				.results.find((user) => user.uuid === 'owner'),
		).toMatchObject({ filesCount: 2, storageQuotaUsed: 30, storageQuota: -1 });
		for (const url of ['/api/v1/users/owner/roles', '/api/v1/users/me']) {
			const detail = await get(url);
			expect(detail.statusCode).toBe(200);
			expect(detail.json()).toMatchObject({ filesCount: 2, storageQuotaUsed: 30, storageQuota: -1 });
		}
	});

	test('enforces role quotas at insertion and keeps deduplication within the owner', async () => {
		const { eq } = await import('drizzle-orm');
		const { roles } = await import('@/db/schema/roles.ts');
		const { fileMetadata } = await import('@/db/schema/files.ts');
		const { insertFile, UploadPolicyError } = await import('@/util/processFile.ts');
		const { hashFile } = await import('@/util/hashFile.ts');
		const ownerId = db.select({ id: users.id }).from(users).where(eq(users.uuid, 'owner')).get()!.id;
		const otherId = db.select({ id: users.id }).from(users).where(eq(users.uuid, 'other')).get()!.id;
		db.update(roles).set({ storage_quota: 50 }).run();
		expect(() =>
			insertFile({
				userId: ownerId,
				uuid: 'quota-rejected',
				identifier: 'quota-rejected',
				filename: 'quota-rejected.png',
				originalFilename: 'quota-rejected.png',
				fileSize: 21,
				hash: 'quota-rejected',
			}),
		).toThrow(UploadPolicyError);
		expect(db.select({ id: files.id }).from(files).where(eq(files.uuid, 'quota-rejected')).get()).toBeUndefined();
		db.update(roles).set({ storage_quota: -1 }).where(eq(roles.uuid, 'role-0')).run();
		const unlimited = insertFile({
			userId: ownerId,
			uuid: 'quota-unlimited',
			identifier: 'quota-unlimited',
			filename: 'quota-unlimited.png',
			originalFilename: 'quota-unlimited.png',
			fileSize: 100,
			hash: 'quota-unlimited',
		});
		expect(unlimited).toBeDefined();
		db.delete(files).where(eq(files.uuid, 'quota-unlimited')).run();
		db.update(roles).set({ storage_quota: 500 }).where(eq(roles.uuid, 'role-1')).run();

		const data = Buffer.from('same-image-bytes');
		const firstHash = await hashFile({ file: Readable.from([data]), userId: ownerId });
		db.update(fileMetadata).set({ hash: firstHash.hash }).where(eq(fileMetadata.uuid, 'metadata-shared-file')).run();
		expect((await hashFile({ file: Readable.from([data]), userId: ownerId })).dbFile?.uuid).toBe('shared-file');
		expect((await hashFile({ file: Readable.from([data]), userId: otherId })).dbFile).toBeUndefined();
		db.update(fileMetadata).set({ hash: 'shared-file' }).where(eq(fileMetadata.uuid, 'metadata-shared-file')).run();
	});

	test('keeps scoped API key permissions out of the session response cache', async () => {
		const scoped = await app.inject({ method: 'GET', url: '/api/v1/users/me', headers: { 'x-api-key': scopedApiKey } });
		expect(scoped.statusCode, scoped.body).toBe(200);
		expect(
			scoped.json<{ permissions: { canUploadFiles: boolean; canManageUsers: boolean } }>().permissions,
		).toMatchObject({
			canUploadFiles: true,
			canManageUsers: false,
		});
		expect(
			(await get('/api/v1/users/me')).json<{ permissions: { canManageUsers: boolean } }>().permissions.canManageUsers,
		).toBe(true);
	});

	test('paginates tag roots before recursive cover and count work', async () => {
		const response = await get('/api/v1/tags?limit=1');
		expect(response.statusCode).toBe(200);
		expect(
			response.json<{
				count: number;
				results: { uuid: string; filesCount: number; coverImage: { uuid: string } | null }[];
			}>(),
		).toMatchObject({
			count: 3,
			results: [{ uuid: 'parent-tag', filesCount: 1, coverImage: { uuid: 'shared-file' } }],
		});
	});

	test('returns every direct tag parent and child', async () => {
		const { eq } = await import('drizzle-orm');
		const { tags, tagsToTags } = await import('@/db/schema/tags.ts');
		const childId = db.select({ id: tags.id }).from(tags).where(eq(tags.uuid, 'child-tag')).get()!.id;
		const otherId = db.select({ id: tags.id }).from(tags).where(eq(tags.uuid, 'other-tag')).get()!.id;
		db.insert(tagsToTags).values({ parent_tag_id: otherId, child_tag_id: childId }).run();
		try {
			const list = await get('/api/v1/tags?limit=10&sort=name-asc');
			expect(list.statusCode, list.body).toBe(200);
			expect(
				list
					.json<{ results: { uuid: string; parents: { uuid: string }[] }[] }>()
					.results.find((tag) => tag.uuid === 'child-tag')
					?.parents.map((parent) => parent.uuid),
			).toEqual(['other-tag', 'parent-tag']);
			const child = await get('/api/v1/tags/child-tag');
			expect(child.statusCode, child.body).toBe(200);
			expect(child.json<{ parents: { uuid: string }[] }>().parents.map((parent) => parent.uuid)).toEqual([
				'other-tag',
				'parent-tag',
			]);
			const other = await get('/api/v1/tags/other-tag');
			expect(other.statusCode, other.body).toBe(200);
			expect(other.json<{ children: { uuid: string }[] }>().children.map((tag) => tag.uuid)).toEqual(['child-tag']);
		} finally {
			db.delete(tagsToTags).where(eq(tagsToTags.parent_tag_id, otherId)).run();
		}
	});

	test('replaces tag parents and prevents new cycles', async () => {
		const { eq, inArray } = await import('drizzle-orm');
		const { tags, tagsToTags } = await import('@/db/schema/tags.ts');
		const ownerId = db.select({ id: users.id }).from(users).where(eq(users.uuid, 'owner')).get()!.id;
		const otherId = db.select({ id: users.id }).from(users).where(eq(users.uuid, 'other')).get()!.id;
		const uuids = ['edit-root', 'edit-child', 'edit-grandchild'];
		for (const uuid of uuids) db.insert(tags).values({ uuid, name: uuid, user_id: ownerId }).run();
		db.insert(tags).values({ uuid: 'foreign-parent', name: 'Foreign', user_id: otherId }).run();
		const patch = (uuid: string, parents: string[]) =>
			app.inject({
				method: 'PATCH',
				url: `/api/v1/tags/${uuid}`,
				headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
				payload: { parents },
			});
		try {
			expect((await patch('edit-child', ['edit-root'])).statusCode).toBe(200);
			expect((await patch('edit-grandchild', ['edit-child'])).statusCode).toBe(200);
			expect((await patch('edit-root', ['edit-grandchild'])).statusCode).toBe(400);
			expect((await patch('edit-root', ['edit-root'])).statusCode).toBe(400);
			expect((await patch('edit-child', ['foreign-parent'])).statusCode).toBe(400);
			expect((await get('/api/v1/tags/edit-child')).json<{ parents: { uuid: string }[] }>().parents).toEqual([
				{ uuid: 'edit-root', name: 'edit-root' },
			]);
			expect((await patch('edit-child', [])).statusCode).toBe(200);
			expect((await get('/api/v1/tags/edit-child')).json<{ parents: unknown[] }>().parents).toEqual([]);
		} finally {
			const ids = db
				.select({ id: tags.id })
				.from(tags)
				.where(inArray(tags.uuid, [...uuids, 'foreign-parent']))
				.all()
				.map((tag) => tag.id);
			db.delete(tagsToTags).where(inArray(tagsToTags.child_tag_id, ids)).run();
			db.delete(tags).where(inArray(tags.id, ids)).run();
		}
	});

	test('does not partially delete a selection with an unavailable file', async () => {
		const response = await app.inject({
			method: 'POST',
			url: '/api/v1/files/bulk-delete',
			headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
			payload: { uuids: ['shared-file', 'missing-file'] },
		});
		expect(response.statusCode).toBe(404);
		expect(
			db
				.select({ id: files.id })
				.from(files)
				.where((await import('drizzle-orm')).eq(files.uuid, 'shared-file'))
				.get(),
		).toBeDefined();
	});

	test('search matches any selected tag, deduplicates input, and terminates tag cycles', async () => {
		const response = await app.inject({
			method: 'POST',
			url: '/api/v1/search',
			headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
			payload: { tagUuids: ['parent-tag', 'other-tag', 'parent-tag'] },
		});
		expect(response.statusCode, response.body).toBe(200);
		expect(response.json<{ count: number }>().count).toBe(2);
		expect(
			response
				.json<{ results: { uuid: string }[] }>()
				.results.map((file) => file.uuid)
				.sort(),
		).toEqual(['exclusive-file', 'shared-file']);
	});

	test('caches normalized search results while isolating callers, filters, pages, and live permissions', async () => {
		const { and, eq } = await import('drizzle-orm');
		const { fileMetadata } = await import('@/db/schema/files.ts');
		const { usersToFolders } = await import('@/db/schema/folders.ts');
		const searchedFiles = await import('@/util/taggedFiles.ts');
		const load = vi.spyOn(searchedFiles, 'loadSearchedFiles');
		const ownerId = db.select().from(users).where(eq(users.uuid, 'owner')).get()!.id;
		const otherId = db.select().from(users).where(eq(users.uuid, 'other')).get()!.id;
		const otherCookie = `${SESSION_COOKIE_NAME}=${(await import('@/services/session.ts')).createSession(otherId, null, null)!.token}`;
		const search = (payload: object, query = '', headers = { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` }) =>
			app.inject({ method: 'POST', url: `/api/v1/search${query}`, headers, payload });
		const body = { tagUuids: ['parent-tag', 'other-tag'], sort: 'smallest' };
		try {
			const first = await search(body, '?limit=1');
			expect(first.statusCode, first.body).toBe(200);
			expect(first.headers['cache-control']).toBe('private, no-store');
			const same = await search(
				{ ...body, tagUuids: ['other-tag', 'parent-tag', 'parent-tag'], query: '  ' },
				'?limit=1&offset=0',
			);
			expect(same.body).toBe(first.body);
			expect(load).toHaveBeenCalledTimes(1);
			const next = await search(body, '?limit=1&offset=1');
			expect(next.json().results[0].uuid).not.toBe(first.json().results[0].uuid);
			expect(load).toHaveBeenCalledTimes(2);
			expect((await search({ ...body, sort: 'largest' }, '?limit=1')).json().results[0].uuid).not.toBe(
				first.json().results[0].uuid,
			);
			expect(load).toHaveBeenCalledTimes(3);
			expect((await search(body, '', { cookie: otherCookie })).statusCode).toBe(400);
			expect((await search({ query: 'shared-file' }, '', { cookie: otherCookie })).json().count).toBe(0);
			const all = await search({ scope: { kind: 'all' }, query: 'other-file' });
			expect(all.json().count).toBe(1);
			const denied = await app.inject({
				method: 'POST',
				url: '/api/v1/search',
				payload: { scope: { kind: 'all' }, query: 'other-file' },
				headers: { 'x-api-key': scopedApiKey },
			});
			expect(denied.statusCode).toBe(403);

			db.update(fileMetadata)
				.set({ source: 'cached-search-source' })
				.where(eq(fileMetadata.uuid, 'metadata-shared-file'))
				.run();
			expect((await search(body, '?limit=1')).json().results[0].fileMetadata.source).toBe('cached-search-source');
			const folder = db.select().from(folders).where(eq(folders.uuid, firstFolderUuid)).get()!;
			expect((await search({ folderUuid: firstFolderUuid })).statusCode).toBe(200);
			db.delete(usersToFolders)
				.where(and(eq(usersToFolders.user_id, ownerId), eq(usersToFolders.folder_id, folder.id)))
				.run();
			try {
				expect((await search({ folderUuid: firstFolderUuid })).statusCode).toBe(400);
			} finally {
				db.insert(usersToFolders).values({ user_id: ownerId, folder_id: folder.id }).run();
			}
		} finally {
			load.mockRestore();
			db.update(fileMetadata).set({ source: null }).where(eq(fileMetadata.uuid, 'metadata-shared-file')).run();
		}
	});

	test('search returns visible file locations without exposing other users’ collections', async () => {
		const { and, eq } = await import('drizzle-orm');
		const { filesToFolders } = await import('@/db/schema/folders.ts');
		const { filesToTags, tags } = await import('@/db/schema/tags.ts');
		const otherId = db.select({ id: users.id }).from(users).where(eq(users.uuid, 'other')).get()!.id;
		const fileId = db.select({ id: files.id }).from(files).where(eq(files.uuid, 'shared-file')).get()!.id;
		const foreignFolderId = db
			.select({ id: folders.id })
			.from(folders)
			.where(eq(folders.uuid, 'other-folder'))
			.get()!.id;
		const foreignTag = db
			.insert(tags)
			.values({ uuid: 'foreign-search-tag', name: 'Private tag', user_id: otherId, created_at: new Date() })
			.returning({ id: tags.id })
			.get()!;
		db.insert(filesToFolders).values({ file_id: fileId, folder_id: foreignFolderId }).run();
		db.insert(filesToTags).values({ file_id: fileId, tag_id: foreignTag.id }).run();
		try {
			const response = await app.inject({
				method: 'POST',
				url: '/api/v1/search',
				headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
				payload: { query: 'shared-file' },
			});
			expect(response.statusCode, response.body).toBe(200);
			expect(response.json()).toMatchObject({
				results: [
					{
						uuid: 'shared-file',
						folders: expect.arrayContaining([
							{ uuid: 'folder-one', name: 'folder-one' },
							{ uuid: 'folder-two', name: 'folder-two' },
						]),
						tags: [{ uuid: 'child-tag', name: 'Child' }],
					},
				],
			});
			const result = response.json<{ results: { folders: { uuid: string }[]; tags: { uuid: string }[] }[] }>()
				.results[0]!;
			expect(result.folders.map((folder) => folder.uuid)).not.toContain('other-folder');
			expect(result.tags.map((tag) => tag.uuid)).not.toContain('foreign-search-tag');
		} finally {
			db.delete(filesToFolders)
				.where(and(eq(filesToFolders.file_id, fileId), eq(filesToFolders.folder_id, foreignFolderId)))
				.run();
			db.delete(filesToTags)
				.where(and(eq(filesToTags.file_id, fileId), eq(filesToTags.tag_id, foreignTag.id)))
				.run();
			db.delete(tags).where(eq(tags.id, foreignTag.id)).run();
		}
	});

	test('searches original filenames without tags and applies type, sort, and pagination', async () => {
		const search = async (payload: Record<string, unknown>, query = '') =>
			app.inject({
				method: 'POST',
				url: `/api/v1/search${query}`,
				headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
				payload,
			});
		const all = await search({});
		expect(all.statusCode, all.body).toBe(200);
		expect(all.json<{ count: number }>().count).toBe(2);

		const named = await search({ query: 'EXCLUSIVE' });
		expect(named.statusCode, named.body).toBe(200);
		expect(named.json<{ results: { uuid: string }[] }>().results.map((file) => file.uuid)).toEqual(['exclusive-file']);

		const page = await search({ type: 'image', sort: 'name-desc' }, '?limit=1&offset=1');
		expect(page.statusCode, page.body).toBe(200);
		expect(page.json<{ count: number; results: { uuid: string }[] }>()).toMatchObject({
			count: 2,
			results: [{ uuid: 'exclusive-file' }],
		});
		expect((await search({ type: 'audio' })).json<{ count: number }>().count).toBe(0);
		expect((await search({ query: 'other-file' })).json<{ count: number }>().count).toBe(0);
		expect((await search({ folderUuid: 'folder-one', query: 'exclusive' })).json<{ count: number }>().count).toBe(1);
		expect((await search({ folderUuid: 'folder-two', query: 'exclusive' })).json<{ count: number }>().count).toBe(0);
		expect((await search({ folderUuid: 'missing' })).statusCode).toBe(400);
		expect((await search({ folderUuid: 'other-folder' })).statusCode).toBe(400);
		expect((await search({ scopeTagUuid: 'parent-tag' })).json<{ count: number }>().count).toBe(1);
		expect(
			(await search({ scopeTagUuid: 'parent-tag', tagUuids: ['other-tag'] })).json<{ count: number }>().count,
		).toBe(0);
		expect(
			(await search({ scopeTagUuid: 'parent-tag', tagUuids: ['child-tag'] })).json<{ count: number }>().count,
		).toBe(1);
		const { eq } = await import('drizzle-orm');
		const { fileMetadata } = await import('@/db/schema/files.ts');
		db.update(fileMetadata)
			.set({ original_filename: 'Budget notes.txt', mime_type: null })
			.where(eq(fileMetadata.uuid, 'metadata-exclusive-file'))
			.run();
		try {
			const documents = await search({ type: 'document', query: 'budget' });
			expect(documents.statusCode, documents.body).toBe(200);
			expect(documents.json<{ count: number; results: { uuid: string }[] }>()).toMatchObject({
				count: 1,
				results: [{ uuid: 'exclusive-file' }],
			});
			expect((await search({ type: 'image' })).json<{ count: number }>().count).toBe(1);
			const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
			expect((await search({ dateFrom: tomorrow })).json<{ count: number }>().count).toBe(0);
			expect((await search({ dateFrom: tomorrow, dateTo: '2020-01-01' })).statusCode).toBe(400);
		} finally {
			db.update(fileMetadata)
				.set({ original_filename: 'exclusive-file.png', mime_type: 'image/png' })
				.where(eq(fileMetadata.uuid, 'metadata-exclusive-file'))
				.run();
		}
	});

	test('searches all files or one uploader before counting and paging', async () => {
		const { eq } = await import('drizzle-orm');
		const { createApiKey } = await import('@/services/apiKey.ts');
		const ownerId = db.select({ id: users.id }).from(users).where(eq(users.uuid, 'owner')).get()!.id;
		const filesKey = createApiKey(ownerId, { permissions: JSON.stringify({ app: ['canManageFiles'] }) }).plainText;
		const usersKey = createApiKey(ownerId, { permissions: JSON.stringify({ app: ['canManageUsers'] }) }).plainText;
		const anonymous = db
			.insert(files)
			.values({
				uuid: 'anonymous-search',
				identifier: 'anonymous-search',
				filename: 'anonymous-search.txt',
				path: 'uploads/anonymous-search.txt',
			})
			.returning({ id: files.id })
			.get()!;
		const search = (payload: Record<string, unknown>, query = '', key?: string) =>
			app.inject({
				method: 'POST',
				url: `/api/v1/search${query}`,
				headers: key ? { 'x-api-key': key } : { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
				payload,
			});
		try {
			const all = await search({ scope: { kind: 'all' } });
			expect(all.statusCode, all.body).toBe(200);
			expect(all.json<{ count: number }>().count).toBe(4);
			expect(all.json()).toMatchObject({
				results: expect.arrayContaining([
					expect.objectContaining({ uuid: 'anonymous-search', user: null }),
					expect.objectContaining({
						uuid: 'other-file',
						user: expect.objectContaining({ uuid: 'other' }),
						isOwner: false,
					}),
				]),
			});

			const page = await search(
				{ scope: { kind: 'all' }, query: 'file', type: 'image', sort: 'name-asc' },
				'?limit=1&offset=1',
			);
			expect(page.statusCode, page.body).toBe(200);
			expect(page.json()).toMatchObject({ count: 3, results: [{ uuid: 'other-file' }] });
			expect((await search({ scope: { kind: 'all' }, query: 'file' }, '?limit=1&offset=50')).json()).toMatchObject({
				count: 3,
				results: [],
			});
			expect((await search({ scope: { kind: 'all' }, folderUuid: 'folder-one' })).json<{ count: number }>().count).toBe(
				2,
			);

			const uploader = await search({ scope: { kind: 'uploader', uploaderUuid: 'other' } });
			expect(uploader.statusCode, uploader.body).toBe(200);
			expect(uploader.json()).toMatchObject({
				count: 1,
				results: [{ uuid: 'other-file', user: { uuid: 'other' }, isOwner: false }],
			});
			expect(
				(await search({ scope: { kind: 'uploader', uploaderUuid: 'other' }, folderUuid: 'folder-one' })).json(),
			).toMatchObject({ count: 0, results: [] });
			expect((await search({ scope: { kind: 'uploader', uploaderUuid: 'missing' } })).statusCode).toBe(404);
			const invalidScope = await search({ scope: { kind: 'all', uploaderUuid: 'other' } });
			expect(invalidScope.statusCode, invalidScope.body).toBe(400);

			expect((await search({ scope: { kind: 'all' } }, '', filesKey)).statusCode).toBe(200);
			expect((await search({ scope: { kind: 'uploader', uploaderUuid: 'other' } }, '', filesKey)).statusCode).toBe(403);
			expect((await search({ scope: { kind: 'all' } }, '', usersKey)).statusCode).toBe(403);
			expect(
				(await search({ scope: { kind: 'uploader', uploaderUuid: 'other' }, ip: '2001:db8::1' }, '', usersKey))
					.statusCode,
			).toBe(403);
			expect(
				(
					await app.inject({
						method: 'GET',
						url: '/api/v1/files?scope=uploader&uploaderUuid=other&ip=2001:db8::1',
						headers: { 'x-api-key': usersKey },
					})
				).statusCode,
			).toBe(403);
			const userManagerResult = await search({ scope: { kind: 'uploader', uploaderUuid: 'other' } }, '', usersKey);
			expect(userManagerResult.statusCode, userManagerResult.body).toBe(200);
			expect(userManagerResult.json()).toMatchObject({
				results: [{ fileMetadata: { originalFilename: 'other-file.png', hash: null, ip: null } }],
			});
		} finally {
			db.delete(files).where(eq(files.id, anonymous.id)).run();
		}
	});

	test('lists paginated folders with correct file counts and covers', async () => {
		const response = await get('/api/v1/folders?limit=1');
		expect(response.statusCode).toBe(200);
		expect(
			response.json<{ count: number; results: { filesCount: number; coverImage: { uuid: string } | null }[] }>()
				.results,
		).toHaveLength(1);
		const named = await get('/api/v1/folders?query=two');
		expect(named.json<{ count: number; results: { uuid: string }[] }>()).toMatchObject({
			count: 1,
			results: [{ uuid: 'folder-two' }],
		});
		const sorted = await get('/api/v1/folders?sort=name-desc&limit=1');
		expect(sorted.json<{ results: { uuid: string }[] }>().results[0]?.uuid).toBe('folder-two');
	});

	test('filters and sorts the tag list by name', async () => {
		const named = await get('/api/v1/tags?query=PAR');
		expect(named.statusCode, named.body).toBe(200);
		expect(named.json<{ count: number; results: { uuid: string }[] }>()).toMatchObject({
			count: 1,
			results: [{ uuid: 'parent-tag' }],
		});
		const sorted = await get('/api/v1/tags?sort=name-asc&limit=1');
		expect(sorted.statusCode, sorted.body).toBe(200);
		expect(sorted.json<{ results: { uuid: string }[] }>().results[0]?.uuid).toBe('child-tag');
	});

	test('reads and updates permissions on roles', async () => {
		const roles = await get('/api/v1/roles');
		expect(roles.statusCode).toBe(200);
		expect(
			roles
				.json<{ results: { uuid: string; permissions: { canManageUsers: boolean } }[] }>()
				.results.find((role) => role.uuid === 'role-0')?.permissions.canManageUsers,
		).toBe(true);
		const empty = await app.inject({
			method: 'PATCH',
			url: '/api/v1/roles/role-1',
			headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
			payload: {},
		});
		expect(empty.statusCode).toBe(400);
		const updated = await app.inject({
			method: 'PATCH',
			url: '/api/v1/roles/role-1',
			headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
			payload: { permissions: { canUploadFiles: false, canCreateTags: false }, storageQuota: 400 },
		});
		expect(updated.statusCode).toBe(200);
		expect(updated.json<{ permissions: { canUploadFiles: boolean }; storageQuota: number }>()).toMatchObject({
			permissions: { canUploadFiles: false },
			storageQuota: 400,
		});
		const changedForMember = await app.inject({
			method: 'PATCH',
			url: '/api/v1/roles/role-0',
			headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
			payload: { permissions: { canCreateTags: false } },
		});
		expect(changedForMember.statusCode).toBe(200);
		expect(
			(await get('/api/v1/users/me')).json<{ permissions: { canCreateTags: boolean } }>().permissions.canCreateTags,
		).toBe(false);
	});

	test('mutates folder and tag memberships through one route with per-target results', async () => {
		const headers = { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` };
		const mutate = (targetType: 'folder' | 'tag', operation: 'add' | 'remove', targetUuid: string) =>
			app.inject({
				method: 'POST',
				url: '/api/v1/file-memberships',
				headers,
				payload: { targetType, operation, targetUuids: [targetUuid, targetUuid], fileUuids: ['exclusive-file'] },
			});

		for (const [targetType, targetUuid] of [
			['folder', 'folder-two'],
			['tag', 'parent-tag'],
		] as const) {
			const added = await mutate(targetType, 'add', targetUuid);
			expect(added.statusCode).toBe(200);
			expect(added.json<{ results: { status: string; succeededFileUuids: string[] }[] }>().results).toMatchObject([
				{ status: 'success', succeededFileUuids: ['exclusive-file'] },
			]);
			const duplicate = await mutate(targetType, 'add', targetUuid);
			expect(duplicate.json<{ results: { failed: { code: string }[] }[] }>().results[0]?.failed).toMatchObject([
				{ code: 'ALREADY_ATTACHED' },
			]);
			const removed = await mutate(targetType, 'remove', targetUuid);
			expect(removed.json<{ results: { status: string }[] }>().results[0]?.status).toBe('success');
		}
	});

	test('refuses to purge a folder owned by someone else, even for a file administrator', async () => {
		const response = await app.inject({
			method: 'POST',
			url: '/api/v1/folders/other-folder/purge',
			headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
		});
		expect(response.statusCode).toBe(404);
		const { eq } = await import('drizzle-orm');
		expect(db.select().from(folders).where(eq(folders.uuid, 'other-folder')).get()).toBeDefined();
	});

	test('purges exclusively owned files and preserves files used in another folder', async () => {
		const { eq } = await import('drizzle-orm');
		const { filesToFolders, usersToFolders, folderShare } = await import('@/db/schema/folders.ts');
		const { auditLogs } = await import('@/db/schema/auditLogs.ts');
		const { getRevisionToken, getFilesRevisionKey, getFolderRevisionKey, getTagRevisionKey } =
			await import('@/util/cache.ts');
		const folder = db.select().from(folders).where(eq(folders.uuid, firstFolderUuid)).get()!;
		const otherFile = db.select().from(files).where(eq(files.uuid, 'other-file')).get()!;
		db.insert(filesToFolders).values({ file_id: otherFile.id, folder_id: folder.id }).run();
		db.insert(usersToFolders).values({ user_id: otherFile.user_id!, folder_id: folder.id }).run();
		db.insert(folderShare).values({ folder_id: folder.id, uuid: 'purge-share', identifier: 'purge-share' }).run();
		const revisionKeys = [
			getFilesRevisionKey(otherFile.user_id),
			getFolderRevisionKey(otherFile.user_id, firstFolderUuid),
			getTagRevisionKey(folder.user_id, 'other-tag'),
		];
		const before = await Promise.all(revisionKeys.map((key) => getRevisionToken(key)));

		const response = await app.inject({
			method: 'POST',
			url: `/api/v1/folders/${firstFolderUuid}/purge`,
			headers: { cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
		});
		expect(response.statusCode).toBe(204);
		expect(db.select().from(files).where(eq(files.uuid, 'other-file')).get()).toBeDefined();
		expect(db.select().from(usersToFolders).where(eq(usersToFolders.folder_id, folder.id)).all()).toEqual([]);
		expect(db.select().from(folderShare).where(eq(folderShare.folder_id, folder.id)).all()).toEqual([]);
		const audit = db.select().from(auditLogs).where(eq(auditLogs.action, 'folder.purged')).get()!;
		expect(audit).toMatchObject({ target_type: 'folder', target_uuid: firstFolderUuid, actor_user_id: folder.user_id });
		expect(JSON.parse(audit.metadata!)).toEqual({ name: folder.name, filesCount: 1 });
		for (const [index, key] of revisionKeys.entries()) expect(await getRevisionToken(key)).not.toBe(before[index]);

		expect(
			db
				.select({ uuid: files.uuid })
				.from(files)
				.all()
				.map((file) => file.uuid),
		).toContain('shared-file');
		expect(db.select({ uuid: files.uuid }).from(files).where(eq(files.uuid, 'exclusive-file')).get()).toBeUndefined();
		expect(
			db.select({ uuid: folders.uuid }).from(folders).where(eq(folders.uuid, firstFolderUuid)).get(),
		).toBeUndefined();
		expect(storage.removeDeletedFiles).toHaveBeenCalledWith(
			expect.arrayContaining([expect.objectContaining({ identifier: 'exclusive-file' })]),
			expect.arrayContaining([expect.objectContaining({ path: 'uploads/quarantine/quarantine-exclusive.png' })]),
		);
	});

	test('rejects an existing session after its user is banned', async () => {
		const { eq } = await import('drizzle-orm');
		db.update(users).set({ banned: true }).where(eq(users.uuid, 'owner')).run();
		expect((await get('/api/v1/files')).statusCode).toBe(401);
		expect(
			(await app.inject({ method: 'GET', url: '/api/v1/files', headers: { 'x-api-key': scopedApiKey } })).statusCode,
		).toBe(401);
	});
});
