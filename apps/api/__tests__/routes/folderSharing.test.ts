import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import { eq, inArray } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { unzipSync, strFromU8 } from 'fflate';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-sharing-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let tables: typeof import('@/db/schema/folders.ts');
let ownerId: number;
let memberId: number;
let ownerCookie: string;
let memberCookie: string;
let outsiderCookie: string;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	tables = await import('@/db/schema/folders.ts');
	const { users } = await import('@/db/schema/users.ts');
	const owner = db.insert(users).values({ uuid: 'owner', username: 'owner', password: 'hash' }).returning().get()!;
	const member = db.insert(users).values({ uuid: 'member', username: 'member', password: 'hash' }).returning().get()!;
	const outsider = db
		.insert(users)
		.values({ uuid: 'outsider', username: 'outsider', password: 'hash' })
		.returning()
		.get()!;
	ownerId = owner.id;
	memberId = member.id;
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	assignAppRoleToUser(ownerId, (await ensureAdminAppRole()).id);
	ownerCookie = `${SESSION_COOKIE_NAME}=${createSession(ownerId, null, null)!.token}`;
	memberCookie = `${SESSION_COOKIE_NAME}=${createSession(memberId, null, null)!.token}`;
	outsiderCookie = `${SESSION_COOKIE_NAME}=${createSession(outsider.id, null, null)!.token}`;
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	app.setErrorHandler((error, _request, reply) => {
		const e = error as { statusCode?: number; message: string };
		return reply.status(e.statusCode ?? 500).send({ message: e.message });
	});
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	for (const route of await Promise.all([
		import('@/routes/v1/folders.ts'),
		import('@/routes/v1/folders/share.ts'),
		import('@/routes/v1/folders/collaborators.ts'),
		import('@/routes/v1/files.ts'),
		import('@/routes/v1/files/root.ts'),
		import('@/routes/v1/search.ts'),
		import('@/routes/v1/tags.ts'),
		import('@/routes/v1/tags/files.ts'),
		import('@/routes/v1/folders/public.ts'),
		import('@/routes/v1/folders/publicZip.ts'),
		import('@/routes/v1/folders/zip.ts'),
		import('@/routes/v1/folders/root.ts'),
		import('@/routes/v1/folders/files.ts'),
		import('@/routes/v1/settings.ts'),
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
const request = (
	method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
	url: string,
	payload?: object,
	cookieValue = ownerCookie,
) => app.inject({ method, url, payload, headers: { cookie: cookieValue } });
function folder(uuid: string, withOwnerMembership = true) {
	const row = db.insert(tables.folders).values({ uuid, name: uuid, user_id: ownerId }).returning().get()!;
	if (withOwnerMembership) db.insert(tables.usersToFolders).values({ folder_id: row.id, user_id: ownerId }).run();
	return row;
}

test('links allow anonymous access until expiry or revocation and never expose private metadata', async () => {
	const row = folder('public');
	const { files, fileMetadata, quarantineFiles } = await import('@/db/schema/files.ts');
	for (let index = 0; index < 3; index++) {
		const file = db
			.insert(files)
			.values({
				uuid: `file-${index}`,
				identifier: `file-${index}`,
				filename: `file-${index}.png`,
				path: `file-${index}.png`,
				user_id: ownerId,
			})
			.returning()
			.get()!;
		db.insert(tables.filesToFolders).values({ folder_id: row.id, file_id: file.id }).run();
		db.insert(fileMetadata)
			.values({
				uuid: `metadata-${index}`,
				file_id: file.id,
				original_filename: 'private-name.png',
				source: 'private-source-reference',
				source_creator: 'private-creator-reference',
				source_creator_url: 'https://private-creator.example/profile',
				source_title: 'private-source-title',
				source_notes: 'private-source-notes',
				source_published_date: '2020-02-29',
				mime_type: 'image/png',
				size: 10,
				hash: 'private-hash',
				ip: '192.0.2.1',
			})
			.run();
		if (index === 2)
			db.insert(quarantineFiles)
				.values({
					uuid: 'quarantine',
					file_id: file.id,
					identifier: 'hidden',
					filename: 'hidden.png',
					path: 'hidden.png',
				})
				.run();
	}
	const created = await request('POST', '/api/v1/folders/public/share', { expiresAt: null });
	expect(created.statusCode, created.body).toBe(200);
	const share = created.json<{ uuid: string; identifier: string }>();
	const publicPath = `/api/v1/folders/public/${share.identifier}`;
	const read = await request('GET', publicPath, undefined, '');
	expect(read.statusCode, read.body).toBe(200);
	expect(read.headers['cache-control']).toBe('no-store');
	expect(read.json().filesCount).toBe(2);
	const first = await request('GET', `${publicPath}/files?limit=1&offset=0`, undefined, '');
	const second = await request('GET', `${publicPath}/files?limit=1&offset=1`, undefined, '');
	expect(first.statusCode, first.body).toBe(200);
	expect(second.statusCode, second.body).toBe(200);
	expect(first.json().results[0].uuid).not.toBe(second.json().results[0].uuid);
	for (const response of [read, first, second])
		for (const secret of [
			'"folders"',
			'"tags"',
			'"user"',
			'"fileExifMetadata"',
			'private-name',
			'private-hash',
			'private-source-reference',
			'private-creator-reference',
			'private-creator.example',
			'private-source-title',
			'private-source-notes',
			'2020-02-29',
			'"sourceCreatorUrl"',
			'"sourceTitle"',
			'"sourceNotes"',
			'"sourcePublishedDate"',
			'"sourceCreator"',
			'"source"',
			'192.0.2.1',
			'file-2',
		])
			expect(response.body).not.toContain(secret);
	expect(
		(
			await request('PATCH', `/api/v1/folders/public/share/${share.uuid}`, {
				expiresAt: new Date(Date.now() - 1000).toISOString(),
			})
		).statusCode,
	).toBe(200);
	expect((await request('GET', publicPath, undefined, '')).statusCode).toBe(404);
	expect((await request('GET', `${publicPath}/files`, undefined, '')).statusCode).toBe(404);
	await request('PATCH', `/api/v1/folders/public/share/${share.uuid}`, { expiresAt: null });
	expect((await request('GET', publicPath, undefined, '')).statusCode).toBe(200);
	expect((await request('DELETE', `/api/v1/folders/public/share/${share.uuid}`)).statusCode).toBe(204);
	expect((await request('GET', publicPath, undefined, '')).statusCode).toBe(404);
	expect((await request('GET', `${publicPath}/files`, undefined, '')).statusCode).toBe(404);
});

test('caches public summaries and pages while keeping expiry, revocation, metadata, and ZIP policy current', async () => {
	const row = folder('cache-public');
	const empty = folder('cache-empty');
	const { files, fileMetadata, quarantineFiles } = await import('@/db/schema/files.ts');
	const { settings } = await import('@/db/schema/settings.ts');
	const mediaCache = await import('@/util/mediaCache.ts');
	const versions = vi.spyOn(mediaCache, 'getThumbnailVersions');
	const expiresAt = new Date(Date.now() + 60_000);
	for (const [index, extension] of ['png', 'txt'].entries()) {
		const file = db
			.insert(files)
			.values({
				uuid: `cache-file-${index}`,
				identifier: `cache-file-${index}`,
				filename: `cache-file-${index}.${extension}`,
				path: `cache-file-${index}.${extension}`,
				user_id: ownerId,
				created_at: new Date(2026, 0, index + 1),
			})
			.returning()
			.get()!;
		db.insert(fileMetadata)
			.values({
				uuid: `cache-metadata-${index}`,
				file_id: file.id,
				original_filename: 'cache-private-name',
				mime_type: index === 0 ? 'image/png' : 'text/plain',
				size: index + 10,
				hash: 'cache-private-hash',
				source: 'cache-private-source',
			})
			.run();
		db.insert(tables.filesToFolders).values({ folder_id: row.id, file_id: file.id }).run();
	}
	db.insert(tables.folderShare)
		.values([
			{
				uuid: 'cache-public-share',
				identifier: 'cache-public-share',
				folder_id: row.id,
				expires_at: expiresAt,
				allow_zip_download: true,
			},
			{ uuid: 'cache-empty-share', identifier: 'cache-empty-share', folder_id: empty.id },
		])
		.run();
	const path = '/api/v1/folders/public/cache-public-share';
	const page = `${path}/files?limit=1&sort=oldest`;
	const read = (url: string) => request('GET', url, undefined, '');
	const oldPolicy = db.select().from(settings).where(eq(settings.key, 'publicZipDownloadsEnabled')).get();
	try {
		const summary = await read(path);
		const first = await read(page);
		expect(summary.statusCode, summary.body).toBe(200);
		expect(summary.json().filesCount).toBe(2);
		expect(first.statusCode, first.body).toBe(200);
		expect(first.json().results[0].uuid).toBe('cache-file-0');
		expect((await read(path)).body).toBe(summary.body);
		expect((await read(`${page}&offset=0&type=all&query=`)).body).toBe(first.body);
		expect(versions).toHaveBeenCalledTimes(2);
		expect(summary.headers['cache-control']).toBe('no-store');
		expect(first.headers['cache-control']).toBe('no-store');
		const next = await read(`${page}&offset=1`);
		expect(next.json().results[0].uuid).toBe('cache-file-1');
		expect((await read(`${page}&type=audio`)).json()).toMatchObject({ count: 0, results: [] });
		expect((await read('/api/v1/folders/public/cache-empty-share')).json().filesCount).toBe(0);
		expect(versions).toHaveBeenCalledTimes(5);

		db.update(tables.folders).set({ is_nsfw: true }).where(eq(tables.folders.id, row.id)).run();
		expect((await read(path)).json().isNSFW).toBe(true);
		expect((await read(page)).json().results[0].isNSFW).toBe(true);
		db.update(fileMetadata).set({ size: 123 }).where(eq(fileMetadata.uuid, 'cache-metadata-0')).run();
		expect((await read(page)).json().results[0].fileMetadata.size).toBe(123);
		const file = db.select().from(files).where(eq(files.uuid, 'cache-file-0')).get()!;
		db.insert(quarantineFiles)
			.values({
				file_id: file.id,
				uuid: 'cache-quarantine',
				identifier: 'cache-quarantine',
				filename: 'cache-quarantine.png',
				path: 'cache-quarantine.png',
			})
			.run();
		expect((await read(path)).json().filesCount).toBe(1);
		const visible = await read(page);
		expect(visible.json()).toMatchObject({ count: 1, results: [{ uuid: 'cache-file-1' }] });
		for (const secret of ['cache-private-name', 'cache-private-hash', 'cache-private-source']) {
			expect(summary.body).not.toContain(secret);
			expect(first.body).not.toContain(secret);
			expect(visible.body).not.toContain(secret);
		}
		db.insert(settings)
			.values({ key: 'publicZipDownloadsEnabled', value: { type: 'boolean', value: true } })
			.onConflictDoUpdate({ target: settings.key, set: { value: { type: 'boolean', value: true } } })
			.run();
		expect((await read(path)).json().canDownloadZip).toBe(true);
		await read(page);
		const callsBeforeExpiry = versions.mock.calls.length;
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date(expiresAt.getTime() + 1_000));
		expect((await read(path)).statusCode).toBe(404);
		expect((await read(page)).statusCode).toBe(404);
		expect(versions).toHaveBeenCalledTimes(callsBeforeExpiry);
		vi.useRealTimers();
		expect((await read(path)).statusCode).toBe(200);
		db.delete(tables.folderShare).where(eq(tables.folderShare.uuid, 'cache-public-share')).run();
		expect((await read(path)).statusCode).toBe(404);
		expect((await read(page)).statusCode).toBe(404);
	} finally {
		vi.useRealTimers();
		versions.mockRestore();
		if (oldPolicy) db.update(settings).set({ value: oldPolicy.value }).where(eq(settings.key, oldPolicy.key)).run();
		else db.delete(settings).where(eq(settings.key, 'publicZipDownloadsEnabled')).run();
	}
});

test('owners add by username or UUID, see only collaborators, and removal revokes cached access', async () => {
	folder('members');
	const path = '/api/v1/folders/members';
	expect((await request('GET', path, undefined, memberCookie)).statusCode).toBe(404);
	const added = await request('PUT', `${path}/collaborators`, { username: ' MEMBER ' });
	expect(added.statusCode, added.body).toBe(200);
	expect(added.json().map((item: { user: { uuid: string } }) => item.user.uuid)).toEqual(['member']);
	expect((await request('PUT', `${path}/collaborators`, { uuid: 'member' })).json()).toHaveLength(1);
	expect((await request('GET', path, undefined, memberCookie)).statusCode).toBe(200);
	expect((await request('GET', `${path}/files`, undefined, memberCookie)).statusCode).toBe(200);
	expect((await request('GET', `${path}/collaborators`)).json()).toHaveLength(1);
	expect((await request('DELETE', `${path}/collaborators/member`)).statusCode).toBe(204);
	expect((await request('GET', path, undefined, memberCookie)).statusCode).toBe(404);
	expect((await request('GET', `${path}/files`, undefined, memberCookie)).statusCode).toBe(404);
	expect((await request('PUT', `${path}/collaborators`, { username: 'missing' })).statusCode).toBe(404);
	expect((await request('PUT', `${path}/collaborators`, { username: 'owner' })).statusCode).toBe(400);
	expect((await request('PUT', `${path}/collaborators`, { uuid: 'member', username: 'member' })).statusCode).toBe(400);
});

test('lists a shared folder once per viewer and restricts the original cover filename to its uploader and managers', async () => {
	const row = folder('collaborator-list');
	const path = '/api/v1/folders/collaborator-list/collaborators';
	expect((await request('PUT', path, { uuid: 'member' })).statusCode).toBe(200);
	expect((await request('PUT', path, { uuid: 'outsider' })).statusCode).toBe(200);

	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const cover = db
		.insert(files)
		.values({ user_id: memberId, uuid: 'cover', identifier: 'cover', filename: 'cover.png', path: 'cover.png' })
		.returning()
		.get()!;
	db.insert(fileMetadata)
		.values({
			file_id: cover.id,
			uuid: 'cover-meta',
			original_filename: 'private.png',
			mime_type: 'image/png',
			size: 1,
			hash: 'cover',
		})
		.run();
	db.insert(tables.filesToFolders).values({ folder_id: row.id, file_id: cover.id }).run();

	for (const [cookieValue, originalFilename] of [
		[ownerCookie, 'private.png'],
		[memberCookie, 'private.png'],
		[outsiderCookie, ''],
	] as const) {
		const response = await request('GET', '/api/v1/folders?query=collaborator-list', undefined, cookieValue);
		expect(response.statusCode, response.body).toBe(200);
		expect(response.json()).toMatchObject({
			count: 1,
			results: [
				{ uuid: row.uuid, coverImage: { uuid: cover.uuid, filename: 'cover.png', fileMetadata: { originalFilename } } },
			],
		});
		expect(response.json().results).toHaveLength(1);
	}
});

test('collaborators can leave but cannot manage others or sharing; nonmembers cannot remove access', async () => {
	folder('permissions');
	const path = '/api/v1/folders/permissions';
	await request('PUT', `${path}/collaborators`, { uuid: 'member' });
	for (const action of [
		request('PUT', `${path}/collaborators`, { uuid: 'outsider' }, memberCookie),
		request('GET', `${path}/collaborators`, undefined, memberCookie),
		request('GET', `${path}/share`, undefined, memberCookie),
		request('DELETE', `${path}/collaborators/member`, undefined, outsiderCookie),
	])
		expect((await action).statusCode).toBe(404);
	expect((await request('POST', `${path}/share`, {}, memberCookie)).statusCode).toBe(401);
	expect((await request('DELETE', `${path}/collaborators/owner`, undefined, memberCookie)).statusCode).toBe(400);
	expect((await request('DELETE', `${path}/collaborators/member`, undefined, memberCookie)).statusCode).toBe(204);
	expect((await request('DELETE', `${path}/collaborators/owner`)).statusCode).toBe(400);
});

test('file insertion rolls back when a resolved folder membership has been removed', async () => {
	const { insertFile, resolveUploadTargets } = await import('@/util/processFile.ts');
	const { files } = await import('@/db/schema/files.ts');
	const row = db
		.insert(tables.folders)
		.values({ uuid: 'revoked-upload', name: 'Uploads', user_id: memberId })
		.returning()
		.get()!;
	db.insert(tables.usersToFolders).values({ folder_id: row.id, user_id: ownerId }).run();
	const target = await resolveUploadTargets({ folderUuid: row.uuid, userId: ownerId });
	const removal = await request('DELETE', `/api/v1/folders/${row.uuid}/collaborators/owner`, undefined, memberCookie);
	expect(removal.statusCode, removal.body).toBe(204);
	expect(() =>
		insertFile({
			...target,
			userId: ownerId,
			uuid: 'revoked-file',
			identifier: 'revoked-file',
			filename: 'revoked-file.txt',
			fileSize: 1,
			hash: 'revoked-file',
		}),
	).toThrow('Folder not found');
	expect(db.select().from(files).where(eq(files.uuid, 'revoked-file')).get()).toBeUndefined();
	expect(db.select().from(tables.filesToFolders).where(eq(tables.filesToFolders.folder_id, row.id)).all()).toEqual([]);
});

test('file detail shows only folders where the uploader is still a member', async () => {
	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const file = db
		.insert(files)
		.values({
			user_id: memberId,
			uuid: 'contribution',
			identifier: 'contribution',
			filename: 'contribution.txt',
			path: 'contribution.txt',
		})
		.returning()
		.get()!;
	db.insert(fileMetadata)
		.values({
			file_id: file.id,
			uuid: 'contribution-meta',
			original_filename: 'original.txt',
			hash: 'contribution',
			size: 1,
		})
		.run();
	const shared = folder('shared-contributions');
	const retained = folder('still-shared');
	for (const collection of [shared, retained]) {
		db.insert(tables.usersToFolders).values({ folder_id: collection.id, user_id: memberId }).run();
		db.insert(tables.filesToFolders).values({ folder_id: collection.id, file_id: file.id }).run();
	}
	const detail = async () => {
		const result = await request('GET', '/api/v1/files/contribution', undefined, memberCookie);
		expect(result.statusCode, result.body).toBe(200);
		return result.json<{ folders: { uuid: string; name: string }[] }>().folders;
	};
	expect(await detail()).toHaveLength(2);
	expect((await request('DELETE', `/api/v1/folders/${shared.uuid}/collaborators/member`)).statusCode).toBe(204);
	expect((await request('PATCH', `/api/v1/folders/${shared.uuid}`, { name: 'Renamed after removal' })).statusCode).toBe(
		200,
	);
	expect(await detail()).toEqual([{ uuid: retained.uuid, name: retained.name }]);
	expect(db.select().from(tables.filesToFolders).where(eq(tables.filesToFolders.file_id, file.id)).all()).toHaveLength(
		2,
	);
});

test('ownership is sufficient to remove a collaborator even without an owner membership row', async () => {
	const row = folder('owner-without-membership', false);
	db.insert(tables.usersToFolders).values({ folder_id: row.id, user_id: memberId }).run();
	expect((await request('DELETE', '/api/v1/folders/owner-without-membership/collaborators/member')).statusCode).toBe(
		204,
	);
	expect(db.select().from(tables.usersToFolders).where(eq(tables.usersToFolders.folder_id, row.id)).all()).toHaveLength(
		0,
	);
});

test('NSFW warnings follow files into search, uploads, tags, and public shares, and clear when the folder changes', async () => {
	const row = folder('sensitive');
	const { files } = await import('@/db/schema/files.ts');
	const { tags, filesToTags } = await import('@/db/schema/tags.ts');
	const file = db.select().from(files).where(eq(files.uuid, 'file-0')).get()!;
	db.insert(tables.filesToFolders).values({ folder_id: row.id, file_id: file.id }).run();
	const tag = db
		.insert(tags)
		.values({ uuid: 'sensitive-tag', name: 'Sensitive tag', user_id: ownerId })
		.returning()
		.get()!;
	db.insert(filesToTags).values({ tag_id: tag.id, file_id: file.id }).run();
	const share = (await request('POST', '/api/v1/folders/sensitive/share', {})).json();
	for (const isNSFW of [true, false]) {
		expect((await request('PATCH', '/api/v1/folders/sensitive', { isNSFW })).statusCode).toBe(200);
		for (const response of [
			await request('GET', '/api/v1/files'),
			await request('POST', '/api/v1/search', {}),
			await request('GET', '/api/v1/tags/sensitive-tag/files'),
			await request('GET', `/api/v1/folders/public/${share.identifier}/files`, undefined, ''),
		]) {
			expect(response.statusCode, response.body).toBe(200);
			expect(response.json().results.find((item: { uuid: string }) => item.uuid === file.uuid)).toMatchObject({
				isNSFW,
			});
		}
		const tagList = await request('GET', '/api/v1/tags');
		expect(tagList.statusCode, tagList.body).toBe(200);
		expect(tagList.json().results.find((item: { uuid: string }) => item.uuid === tag.uuid).coverImage).toMatchObject({
			isNSFW,
		});
	}
});

test('public file search filters before pagination and never searches private names or other folders', async () => {
	const row = folder('public-search');
	const { files, fileMetadata, quarantineFiles } = await import('@/db/schema/files.ts');
	const entries = [
		['Alpha.png', 'image/png', 40],
		['beta.png', 'image/png', 20],
		['gamma.mp4', 'video/mp4', 30],
		['delta.mp3', 'audio/mpeg', 10],
		['notes.txt', 'application/octet-stream', 50],
		['archive.bin', 'application/octet-stream', 60],
		['hidden.png', 'image/png', 90],
		['outside.png', 'image/png', 100],
	] as const;
	for (const [index, [name, mime, size]] of entries.entries()) {
		const file = db
			.insert(files)
			.values({
				uuid: `public-search-${index}`,
				identifier: `public-search-${index}`,
				filename: name,
				path: name,
				user_id: ownerId,
				created_at: new Date(1700000000000 + index * 1000),
			})
			.returning()
			.get()!;
		db.insert(fileMetadata)
			.values({
				uuid: `public-search-meta-${index}`,
				file_id: file.id,
				original_filename: 'secret-private-name.png',
				mime_type: mime,
				size,
				hash: 'private-hash',
				ip: '192.0.2.1',
			})
			.run();
		if (name !== 'outside.png') db.insert(tables.filesToFolders).values({ folder_id: row.id, file_id: file.id }).run();
		if (name === 'hidden.png')
			db.insert(quarantineFiles)
				.values({
					file_id: file.id,
					uuid: 'public-search-held',
					identifier: 'public-search-held',
					filename: 'held.png',
					path: 'held.png',
				})
				.run();
	}
	const share = (await request('POST', '/api/v1/folders/public-search/share', {})).json();
	const path = `/api/v1/folders/public/${share.identifier}/files`;
	const get = async (query: string) => {
		const response = await request('GET', `${path}?${query}`, undefined, '');
		expect(response.statusCode, response.body).toBe(200);
		expect(response.body).not.toContain('secret-private-name');
		expect(response.body).not.toContain('private-hash');
		return response.json();
	};
	const page = await get('type=image&sort=name-asc&limit=1&offset=1');
	expect(page.count).toBe(2);
	expect(page.results.map((file: { filename: string }) => file.filename)).toEqual(['beta.png']);
	expect((await get('query=ALPHA')).count).toBe(1);
	for (const query of ['secret-private-name', 'hidden', 'outside', '%', '_'])
		expect((await get(`query=${encodeURIComponent(query)}`)).count).toBe(0);
	for (const [type, name] of [
		['video', 'gamma.mp4'],
		['audio', 'delta.mp3'],
		['document', 'notes.txt'],
		['other', 'archive.bin'],
	]) {
		const result = await get(`type=${type}`);
		expect(result.count).toBe(1);
		expect(result.results[0].filename).toBe(name);
	}
	for (const [sort, name] of [
		['newest', 'archive.bin'],
		['oldest', 'Alpha.png'],
		['name-asc', 'Alpha.png'],
		['name-desc', 'notes.txt'],
		['largest', 'archive.bin'],
		['smallest', 'delta.mp3'],
	])
		expect((await get(`sort=${sort}&limit=1`)).results[0].filename).toBe(name);
	expect((await request('GET', `${path}?type=invalid`, undefined, '')).statusCode).toBe(400);
	await request('DELETE', `/api/v1/folders/public-search/share/${share.uuid}`);
	expect((await request('GET', `${path}?query=Alpha`, undefined, '')).statusCode).toBe(404);
});

test('non-admins see the current ZIP policy even when older setting rows are marked private', async () => {
	const { settings } = await import('@/db/schema/settings.ts');
	const { bumpRevision, getSettingsRevisionKey } = await import('@/util/cache.ts');
	for (const [key, value] of [
		['zippingEnabled', false],
		['publicZipDownloadsEnabled', true],
	] as const)
		db.insert(settings)
			.values({ key, value: { type: 'boolean', value }, public: false })
			.onConflictDoUpdate({ target: settings.key, set: { value: { type: 'boolean', value }, public: false } })
			.run();
	try {
		await bumpRevision(getSettingsRevisionKey(memberId));
		const initial = await request('GET', '/api/v1/settings', undefined, memberCookie);
		expect(initial.statusCode, initial.body).toBe(200);
		expect(initial.json()).toMatchObject({
			zippingEnabled: { value: false, public: true },
			publicZipDownloadsEnabled: { value: true, public: true },
		});
		expect(initial.json()).not.toHaveProperty('secret');
		expect(initial.json()).not.toHaveProperty('thumbnailGenerationEnabled');
		const anonymous = await request('GET', '/api/v1/settings', undefined, '');
		expect(anonymous.json()).toMatchObject({
			zippingEnabled: { value: false, public: true },
			publicZipDownloadsEnabled: { value: true, public: true },
		});
		const updated = await request('PATCH', '/api/v1/settings', {
			zippingEnabled: { value: true },
			publicZipDownloadsEnabled: { value: false },
		});
		expect(updated.statusCode, updated.body).toBe(204);
		const current = await request('GET', '/api/v1/settings', undefined, memberCookie);
		expect(current.json()).toMatchObject({
			zippingEnabled: { value: true },
			publicZipDownloadsEnabled: { value: false },
		});
	} finally {
		db.delete(settings)
			.where(inArray(settings.key, ['zippingEnabled', 'publicZipDownloadsEnabled']))
			.run();
	}
});

test('public ZIP downloads require both settings and link consent, preserve expiry, and expose only public files', async () => {
	const row = folder('zip-policy');
	const { files, fileMetadata, quarantineFiles } = await import('@/db/schema/files.ts');
	const { settings } = await import('@/db/schema/settings.ts');
	const set = (key: string, value: boolean) =>
		db
			.insert(settings)
			.values({ key, value: { type: 'boolean', value } })
			.onConflictDoUpdate({ target: settings.key, set: { value: { type: 'boolean', value } } })
			.run();
	const filename = `public-zip-${row.id}-${Date.now()}.txt`;
	const diskPath = resolve('../../uploads', filename);
	mkdirSync(resolve('../../uploads'), { recursive: true });
	writeFileSync(diskPath, 'public contents');
	try {
		for (const hidden of [false, true]) {
			const file = db
				.insert(files)
				.values({
					uuid: `zip-${hidden}`,
					identifier: `zip-${hidden}`,
					filename: hidden ? `hidden-${filename}` : filename,
					path: hidden ? `hidden-${filename}` : filename,
					user_id: ownerId,
				})
				.returning()
				.get()!;
			db.insert(fileMetadata)
				.values({
					uuid: `zip-meta-${hidden}`,
					file_id: file.id,
					original_filename: 'private-original-name.txt',
					hash: 'private-hash',
					size: 15,
				})
				.run();
			db.insert(tables.filesToFolders).values({ folder_id: row.id, file_id: file.id }).run();
			if (hidden)
				db.insert(quarantineFiles)
					.values({
						uuid: 'zip-held',
						identifier: 'zip-held',
						filename: 'zip-held',
						path: 'zip-held',
						file_id: file.id,
					})
					.run();
		}
		const expiry = new Date(Date.now() + 86400000).toISOString();
		const created = await request('POST', '/api/v1/folders/zip-policy/share', { expiresAt: expiry });
		expect(created.statusCode).toBe(200);
		const share = created.json();
		expect(share.allowZipDownload).toBe(false);
		const edit = `/api/v1/folders/zip-policy/share/${share.uuid}`;
		const publicPath = `/api/v1/folders/public/${share.identifier}`;
		const head = () => app.inject({ method: 'HEAD', url: `${publicPath}/zip` });
		expect((await head()).statusCode).toBe(403);
		const enabled = await request('PATCH', edit, { allowZipDownload: true });
		expect(enabled.json()).toMatchObject({ allowZipDownload: true, expiresAt: expiry });
		expect((await head()).statusCode).toBe(403);
		expect((await request('GET', publicPath, undefined, '')).json().canDownloadZip).toBe(false);
		set('publicZipDownloadsEnabled', true);
		expect((await head()).statusCode).toBe(200);
		expect((await request('GET', publicPath, undefined, '')).json().canDownloadZip).toBe(true);
		const zip = await request('GET', `${publicPath}/zip`, undefined, '');
		expect(zip.statusCode, zip.body).toBe(200);
		expect(zip.headers['cache-control']).toBe('no-store');
		expect(zip.headers['content-type']).toContain('application/zip');
		const archive = unzipSync(zip.rawPayload);
		expect(Object.keys(archive)).toEqual([filename]);
		expect(strFromU8(archive[filename]!)).toBe('public contents');
		set('zippingEnabled', false);
		expect((await head()).statusCode).toBe(403);
		expect((await request('GET', publicPath, undefined, '')).json().canDownloadZip).toBe(false);
		set('zippingEnabled', true);
		expect((await request('PATCH', edit, { allowZipDownload: false })).json().expiresAt).toBe(expiry);
		expect((await head()).statusCode).toBe(403);
		await request('PATCH', edit, { allowZipDownload: true });
		const expired = await request('PATCH', edit, { expiresAt: new Date(Date.now() - 1000).toISOString() });
		expect(expired.json().allowZipDownload).toBe(true);
		expect((await head()).statusCode).toBe(404);
		await request('PATCH', edit, { expiresAt: null });
		expect((await head()).statusCode).toBe(200);
		await request('DELETE', edit);
		expect((await head()).statusCode).toBe(404);
		expect((await request('GET', `${publicPath}/zip`, undefined, '')).statusCode).toBe(404);
		db.insert(tables.usersToFolders).values({ user_id: memberId, folder_id: row.id }).run();
		const collaboratorZip = await request('GET', '/api/v1/folders/zip-policy/zip', undefined, memberCookie);
		expect(collaboratorZip.statusCode).toBe(200);
		expect(Object.keys(unzipSync(collaboratorZip.rawPayload))).toEqual([filename]);
		const search = (query: string, cookie: string) =>
			request('POST', '/api/v1/search', { folderUuid: row.uuid, query }, cookie);
		expect((await search('private-original-name', memberCookie)).json().count).toBe(0);
		expect((await search(filename, memberCookie)).json().count).toBeGreaterThan(0);
		expect((await search('private-original-name', ownerCookie)).json().count).toBeGreaterThan(0);
		const memberZip = () => request('GET', '/api/v1/folders/zip-policy/zip');
		const first = await memberZip();
		expect(first.statusCode).toBe(200);
		expect(Object.keys(unzipSync(first.rawPayload))).toEqual(['private-original-name.txt']);
		db.delete(tables.filesToFolders).where(eq(tables.filesToFolders.folder_id, row.id)).run();
		const second = await memberZip();
		expect(second.headers['cache-control']).toContain('no-store');
		expect(Object.keys(unzipSync(second.rawPayload))).toEqual([]);
		const empty = folder('zip-empty');
		const emptyShare = (
			await request('POST', `/api/v1/folders/${empty.uuid}/share`, { allowZipDownload: true })
		).json();
		const emptyZip = await request('GET', `/api/v1/folders/public/${emptyShare.identifier}/zip`, undefined, '');
		expect(emptyZip.statusCode).toBe(200);
		expect(Object.keys(unzipSync(emptyZip.rawPayload))).toEqual([]);
	} finally {
		rmSync(diskPath, { force: true });
		set('publicZipDownloadsEnabled', false);
		set('zippingEnabled', true);
	}
});
