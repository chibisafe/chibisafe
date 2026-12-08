import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import cookie from '@fastify/cookie';
import Database from 'better-sqlite3';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';

import { migrate } from '@/db/runMigrations.ts';
import { instanceStatisticsGetResponseSchema, statisticsGetResponseSchema } from '@/schemas/statistics.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-statistics-'));
const previousDatabase = process.env.DATABASE_FILE;
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let ownerId: number;
let cookieHeader: string;
let apiKey: string;
let emptyCookie: string;
let settingsManagerCookie: string;
let fileManagerCookie: string;
let fileManagerRoleId: number;
let fileManagerKey: string;
let restrictedAdminKey: string;
const instanceStatisticsPath = '/api/v1/admin/statistics';

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const [owner, other, empty, fileManager] = db
		.insert(users)
		.values([
			{ uuid: 'stats-owner', username: 'stats_owner', password: 'hash' },
			{ uuid: 'stats-other', username: 'stats_other', password: 'hash' },
			{ uuid: 'stats-empty', username: 'stats_empty', password: 'hash' },
			{ uuid: 'stats-file-manager', username: 'stats_file_manager', password: 'hash' },
		])
		.returning()
		.all();
	ownerId = owner!.id;
	const otherId = other!.id;
	// Even a manager receives only their personal library.
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	assignAppRoleToUser(ownerId, (await ensureAdminAppRole()).id);
	const { roles } = await import('@/db/schema/roles.ts');
	const [settingsRole, filesRole] = db
		.insert(roles)
		.values([
			{ uuid: 'settings-only', name: 'Settings only', can_manage_settings: true },
			{ uuid: 'files-only', name: 'Files only', can_manage_files: true },
		])
		.returning({ id: roles.id })
		.all();
	fileManagerRoleId = filesRole!.id;
	assignAppRoleToUser(otherId, settingsRole!.id);
	assignAppRoleToUser(fileManager!.id, fileManagerRoleId);
	const { createSession } = await import('@/services/session.ts');
	cookieHeader = `${SESSION_COOKIE_NAME}=${createSession(ownerId, null, null)!.token}`;
	emptyCookie = `${SESSION_COOKIE_NAME}=${createSession(empty!.id, null, null)!.token}`;
	settingsManagerCookie = `${SESSION_COOKIE_NAME}=${createSession(otherId, null, null)!.token}`;
	fileManagerCookie = `${SESSION_COOKIE_NAME}=${createSession(fileManager!.id, null, null)!.token}`;
	const { createApiKey } = await import('@/services/apiKey.ts');
	apiKey = createApiKey(ownerId, {}).plainText;
	fileManagerKey = createApiKey(fileManager!.id, {
		permissions: JSON.stringify({ app: ['canManageFiles'] }),
	}).plainText;
	restrictedAdminKey = createApiKey(ownerId, { permissions: JSON.stringify({ app: ['canManageSettings'] }) }).plainText;
	const { files, fileMetadata, quarantineFiles } = await import('@/db/schema/files.ts');
	const addFile = (uuid: string, userId: number | null, createdAt: string) =>
		db
			.insert(files)
			.values({
				uuid,
				identifier: uuid,
				filename: `${uuid}.BIN`,
				path: join(directory, uuid),
				user_id: userId,
				created_at: new Date(createdAt),
			})
			.returning()
			.get();
	const rows = [
		{
			uuid: 'landscape',
			name: 'Photo.PNG',
			size: 100,
			mime: 'image/png',
			width: 200,
			height: 100,
			hash: 'duplicate',
			status: 'completed',
			date: '2026-09-30T23:30:00Z',
		},
		{
			uuid: 'square-low',
			name: 'portrait.JPG',
			size: 50,
			mime: 'image/jpeg',
			width: 95,
			height: 100,
			hash: 'jpeg',
			status: 'pending',
			date: '2026-10-01T00:00:00Z',
		},
		{
			uuid: 'video',
			name: 'movie.mkv',
			size: 1_000,
			mime: 'video/x-matroska',
			width: 100,
			height: 200,
			hash: 'video',
			status: 'failed',
			date: '2026-10-01T10:00:00Z',
		},
		{
			uuid: 'zero',
			name: 'empty.txt',
			size: 0,
			mime: 'text/plain',
			width: 100,
			height: 100,
			hash: '',
			status: 'skipped',
			date: '2026-10-01T12:00:00Z',
		},
		{
			uuid: 'square-high',
			name: 'copy.png',
			size: 100,
			mime: 'image/png',
			width: 105,
			height: 100,
			hash: 'duplicate',
			status: 'completed',
			date: '2026-10-03T01:00:00+02:00',
		},
		{
			uuid: 'invalid-dimensions',
			name: 'no-size.png',
			size: 25,
			mime: 'image/png',
			width: 0,
			height: 100,
			hash: '  ',
			status: 'unknown',
			date: '2026-10-02T00:00:00Z',
		},
		{
			uuid: 'dotfile',
			name: '.env',
			size: 10,
			mime: null,
			width: null,
			height: null,
			hash: 'dotfile',
			status: 'unknown',
			date: '2026-09-30T00:00:00Z',
		},
	] satisfies {
		uuid: string;
		name: string;
		size: number;
		mime: string | null;
		width: number | null;
		height: number | null;
		hash: string;
		status: (typeof fileMetadata.$inferInsert)['processing_status'];
		date: string;
	}[];
	const ids = new Map<string, number>();
	for (const row of rows) {
		const file = addFile(row.uuid, ownerId, row.date)!;
		ids.set(row.uuid, file.id);
		db.insert(fileMetadata)
			.values({
				file_id: file.id,
				uuid: `metadata-${row.uuid}`,
				original_filename: row.name,
				size: row.size,
				mime_type: row.mime,
				original_width: row.width,
				original_height: row.height,
				hash: row.hash,
				processing_status: row.status,
				source: row.uuid === 'landscape' ? 'https://artist.example/art' : ' ',
				source_creator: row.uuid === 'landscape' ? 'Artist' : null,
				source_notes: row.uuid === 'dotfile' ? 'Attribution notes' : null,
			})
			.run();
	}
	addFile('missing-metadata', ownerId, '2026-10-02T12:00:00Z');
	const foreign = addFile('foreign-file', otherId, '2020-01-01T00:00:00Z')!;
	const anonymous = addFile('anonymous-file', null, '2020-01-01T00:00:00Z')!;
	for (const file of [foreign, anonymous])
		db.insert(fileMetadata)
			.values({
				file_id: file.id,
				uuid: `metadata-${file.uuid}`,
				original_filename: 'secret.zip',
				size: 99_999,
				mime_type: 'application/zip',
				hash: 'duplicate',
			})
			.run();
	db.insert(quarantineFiles)
		.values([
			{
				file_id: ids.get('video')!,
				uuid: 'quarantine-video',
				identifier: 'quarantine-video',
				filename: 'quarantine-video.mkv',
				path: join(directory, 'quarantine-video'),
			},
			{
				file_id: anonymous.id,
				uuid: 'quarantine-anonymous',
				identifier: 'quarantine-anonymous',
				filename: 'quarantine-anonymous.zip',
				path: join(directory, 'quarantine-anonymous'),
			},
		])
		.run();
	const { folders, filesToFolders, usersToFolders } = await import('@/db/schema/folders.ts');
	const { tags, filesToTags, tagsToTags } = await import('@/db/schema/tags.ts');
	for (const [index, uuid] of ['populated', 'also-populated', 'empty', 'foreign-members-only', 'shared'].entries()) {
		const folder = db
			.insert(folders)
			.values({ uuid, name: uuid, user_id: uuid === 'shared' ? otherId : ownerId })
			.returning()
			.get()!;
		const tag = db
			.insert(tags)
			.values({ uuid, name: uuid, user_id: uuid === 'shared' ? otherId : ownerId })
			.returning()
			.get()!;
		db.insert(usersToFolders).values({ user_id: ownerId, folder_id: folder.id }).run();
		if (uuid !== 'empty') {
			const fileId = uuid === 'foreign-members-only' ? foreign.id : ids.get('landscape')!;
			db.insert(filesToFolders).values({ file_id: fileId, folder_id: folder.id }).run();
			db.insert(filesToTags).values({ file_id: fileId, tag_id: tag.id }).run();
		}
		if (uuid === 'shared') {
			db.insert(filesToFolders).values({ file_id: anonymous.id, folder_id: folder.id }).run();
			db.insert(filesToTags).values({ file_id: anonymous.id, tag_id: tag.id }).run();
		}
		// Cyclic tag hierarchies do not inflate direct membership counts or hang the request.
		if (index === 0) db.insert(tagsToTags).values({ parent_tag_id: tag.id, child_tag_id: tag.id }).run();
	}
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	app.setErrorHandler((error, _request, reply) =>
		reply.status(error.statusCode ?? 500).send({ message: error.message }),
	);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/statistics.ts')).default);
	await app.register((await import('@/routes/v1/admin/statistics.ts')).default);
	await app.ready();
});

afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	if (previousDatabase === undefined) delete process.env.DATABASE_FILE;
	else process.env.DATABASE_FILE = previousDatabase;
});

async function statistics(query = '') {
	const response = await app.inject({ url: `/api/v1/statistics${query}`, headers: { cookie: cookieHeader } });
	expect(response.statusCode, response.body).toBe(200);
	expect(response.headers['cache-control']).toBe('private, max-age=0, must-revalidate');
	return statisticsGetResponseSchema.parse(response.json());
}

test('aggregates all owned files, including quarantine and missing metadata, without exposing other libraries', async () => {
	const result = await statistics();
	expect(result.summary).toEqual({
		totalFiles: 8,
		totalBytes: 1_285,
		averageFileSize: 1_285 / 7,
		filesWithMetadata: 7,
		filesWithoutMetadata: 1,
		quarantinedFiles: 1,
	});
	expect(result.byCategory).toEqual([
		{ key: 'image', count: 4, bytes: 275 },
		{ key: 'application', count: 2, bytes: 10 },
		{ key: 'text', count: 1, bytes: 0 },
		{ key: 'video', count: 1, bytes: 1_000 },
	]);
	expect(result.byExtension).toContainEqual({ key: 'png', count: 3, bytes: 225 });
	expect(result.byExtension).toContainEqual({ key: '', count: 1, bytes: 10 });
	expect(result.byMimeType).toContainEqual({ key: 'application/octet-stream', count: 2, bytes: 10 });
	expect(result.largestFiles[0]).toMatchObject({ uuid: 'video', size: 1_000, quarantined: true });
	expect(result.smallestFiles[0]).toMatchObject({ uuid: 'zero', size: 0 });
	expect(result.largestFiles).toHaveLength(5);
	for (const list of [result.byCategory, result.byExtension, result.byMimeType]) {
		expect(list.reduce((sum, row) => sum + row.count, 0)).toBe(8);
		expect(list.reduce((sum, row) => sum + row.bytes, 0)).toBe(1_285);
	}
	expect(JSON.stringify(result)).not.toMatch(/foreign-file|anonymous-file|secret\.zip|quarantine-video/);
});

test('aggregates every current upload and counts direct memberships and duplicate hashes across owners', async () => {
	const response = await app.inject({
		url: `${instanceStatisticsPath}?topLimit=2`,
		headers: { cookie: fileManagerCookie },
	});
	expect(response.statusCode, response.body).toBe(200);
	const result = instanceStatisticsGetResponseSchema.parse(response.json());
	expect(result.scope).toBe('instance');
	expect(result.summary).toEqual({
		totalFiles: 10,
		totalBytes: 201_283,
		averageFileSize: 201_283 / 9,
		filesWithMetadata: 9,
		filesWithoutMetadata: 1,
		quarantinedFiles: 2,
	});
	expect(result.largestFiles).toMatchObject([
		{ uuid: 'foreign-file', filename: 'foreign-file.BIN', originalFilename: 'secret.zip', quarantined: false },
		{ uuid: 'anonymous-file', filename: 'anonymous-file.BIN', originalFilename: 'secret.zip', quarantined: true },
	]);
	expect(result.smallestFiles.map(({ uuid }) => uuid)).toEqual(['zero', 'dotfile']);
	expect(result.uploads.byDay[0]).toEqual({ period: '2020-01-01', count: 2, bytes: 199_998 });
	expect(result.duplicates).toEqual({ filesWithHash: 7, groups: 1, redundantFiles: 3, redundantBytes: 100_199 });
	expect(result.organization).toEqual({
		folders: { total: 5, populated: 4, empty: 1 },
		tags: { total: 5, populated: 4, empty: 1 },
		filesInFolders: 3,
		filesWithTags: 3,
	});
	expect(response.body).not.toContain('quarantine-anonymous.zip');
	expect(response.body).not.toContain('https://artist.example/art');
});

test('authorizes instance statistics before using the cached body or ETag', async () => {
	const { eq } = await import('drizzle-orm');
	const { roles } = await import('@/db/schema/roles.ts');
	const url = instanceStatisticsPath;
	const first = await app.inject({ url, headers: { cookie: fileManagerCookie } });
	expect(first.statusCode, first.body).toBe(200);
	expect(first.headers['cache-control']).toBe('private, max-age=0, must-revalidate');
	const etag = first.headers.etag!;
	expect(etag).toBeTypeOf('string');
	expect((await app.inject({ url, headers: { cookie: cookieHeader, 'if-none-match': etag } })).statusCode).toBe(304);
	expect((await app.inject({ url, headers: { 'x-api-key': fileManagerKey } })).body).toBe(first.body);
	const limited = await app.inject({
		url: `${url}?topLimit=1`,
		headers: { cookie: fileManagerCookie, 'if-none-match': etag },
	});
	expect(limited.statusCode).toBe(200);
	expect(limited.headers.etag).not.toBe(etag);
	const { largestFiles, smallestFiles } = instanceStatisticsGetResponseSchema.parse(limited.json());
	expect(largestFiles).toHaveLength(1);
	expect(smallestFiles).toHaveLength(1);
	expect((await app.inject({ url, headers: { 'if-none-match': etag } })).statusCode).toBe(401);
	for (const headers of [
		{ cookie: emptyCookie },
		{ cookie: settingsManagerCookie },
		{ cookie: cookieHeader, 'x-api-key': restrictedAdminKey },
	]) {
		const denied = await app.inject({ url, headers: { ...headers, 'if-none-match': etag } });
		expect(denied.statusCode).toBe(403);
		expect(denied.headers.etag).toBeUndefined();
		expect(denied.json()).toEqual({ message: 'Manage all files permission is required.' });
	}
	const personal = await app.inject({
		url: '/api/v1/statistics',
		headers: { cookie: cookieHeader, 'if-none-match': etag },
	});
	expect(personal.statusCode).toBe(200);
	expect(statisticsGetResponseSchema.parse(personal.json()).scope).toBe('personal');
	expect(personal.body).not.toContain('secret.zip');
	expect((await app.inject({ url: `${url}?topLimit=21`, headers: { cookie: cookieHeader } })).statusCode).toBe(400);
	try {
		db.update(roles).set({ can_manage_files: false }).where(eq(roles.id, fileManagerRoleId)).run();
		for (const headers of [{ cookie: fileManagerCookie }, { 'x-api-key': fileManagerKey }]) {
			const denied = await app.inject({ url, headers: { ...headers, 'if-none-match': etag } });
			expect(denied.statusCode).toBe(403);
			expect(denied.headers.etag).toBeUndefined();
		}
	} finally {
		db.update(roles).set({ can_manage_files: true }).where(eq(roles.id, fileManagerRoleId)).run();
	}
});

test('refreshes an instance snapshot after another connection updates anonymous metadata', async () => {
	const url = `${instanceStatisticsPath}?topLimit=1`;
	const headers = { cookie: fileManagerCookie };
	const first = await app.inject({ url, headers });
	expect(first.statusCode, first.body).toBe(200);
	const writer = new Database(join(directory, 'test.db'));
	const setSize = writer.prepare('UPDATE file_metadata SET size = ? WHERE uuid = ?');
	try {
		setSize.run(100_000, 'metadata-anonymous-file');
		const updated = await app.inject({ url, headers: { ...headers, 'if-none-match': first.headers.etag } });
		expect(updated.statusCode, updated.body).toBe(200);
		expect(updated.headers.etag).not.toBe(first.headers.etag);
		const result = instanceStatisticsGetResponseSchema.parse(updated.json());
		expect(result.summary.totalBytes).toBe(201_284);
		expect(result.largestFiles.map(({ uuid }) => uuid)).toEqual(['anonymous-file']);
	} finally {
		setSize.run(99_999, 'metadata-anonymous-file');
		writer.close();
	}
});

test('returns UTC inventory upload activity with deterministic ties and unrounded byte totals', async () => {
	const { uploads } = await statistics();
	expect(uploads.byDay).toEqual([
		{ period: '2026-09-30', count: 2, bytes: 110 },
		{ period: '2026-10-01', count: 3, bytes: 1_050 },
		{ period: '2026-10-02', count: 3, bytes: 125 },
	]);
	expect(uploads.byMonth).toEqual([
		{ period: '2026-09', count: 2, bytes: 110 },
		{ period: '2026-10', count: 6, bytes: 1_175 },
	]);
	expect(uploads.busiestDay).toEqual(uploads.byDay[1]);
	expect(uploads.firstUploadAt).toBe('2026-09-30T00:00:00.000Z');
	expect(uploads.latestUploadAt).toBe('2026-10-02T23:00:00.000Z');
});

test('counts duplicate copies, orientation boundaries, source coverage, and processing outcomes', async () => {
	const result = await statistics();
	expect(result.duplicates).toEqual({ filesWithHash: 5, groups: 1, redundantFiles: 1, redundantBytes: 100 });
	expect(result.media).toEqual({
		totalFiles: 5,
		withDimensions: 4,
		withoutDimensions: 1,
		landscape: 1,
		portrait: 1,
		nearSquare: 2,
	});
	expect(result.sources).toEqual({ filesWithSource: 1, filesWithCreator: 1, filesWithSourceMetadata: 2 });
	expect(result.processing).toEqual([
		{ status: 'unknown', count: 3 },
		{ status: 'pending', count: 1 },
		{ status: 'completed', count: 2 },
		{ status: 'failed', count: 1 },
		{ status: 'skipped', count: 1 },
	]);
	expect(result.organization).toEqual({
		folders: { total: 4, populated: 2, empty: 2 },
		tags: { total: 4, populated: 2, empty: 2 },
		filesInFolders: 1,
		filesWithTags: 1,
	});
});

test('supports API keys, bounds extreme lists, and rejects unauthenticated access and invalid options', async () => {
	expect((await statistics('?topLimit=1')).largestFiles).toHaveLength(1);
	for (const value of ['0', '21', '1.5', 'nope']) {
		expect(
			(await app.inject({ url: `/api/v1/statistics?topLimit=${value}`, headers: { cookie: cookieHeader } })).statusCode,
		).toBe(400);
	}
	expect((await app.inject({ url: '/api/v1/statistics' })).statusCode).toBe(401);
	const response = await app.inject({ url: '/api/v1/statistics', headers: { 'x-api-key': apiKey } });
	expect(response.statusCode).toBe(200);
	expect(statisticsGetResponseSchema.parse(response.json()).summary.totalFiles).toBe(8);
});

test('returns a complete zero-valued response for an empty library', async () => {
	const response = await app.inject({ url: '/api/v1/statistics', headers: { cookie: emptyCookie } });
	expect(response.statusCode, response.body).toBe(200);
	const result = statisticsGetResponseSchema.parse(response.json());
	expect(result.summary).toEqual({
		totalFiles: 0,
		totalBytes: 0,
		averageFileSize: null,
		filesWithMetadata: 0,
		filesWithoutMetadata: 0,
		quarantinedFiles: 0,
	});
	expect(result.uploads).toEqual({
		timezone: 'UTC',
		firstUploadAt: null,
		latestUploadAt: null,
		busiestDay: null,
		byDay: [],
		byMonth: [],
	});
	expect(result.largestFiles).toEqual([]);
	expect(result.smallestFiles).toEqual([]);
	expect(result.duplicates).toEqual({ filesWithHash: 0, groups: 0, redundantFiles: 0, redundantBytes: 0 });
	expect(result.processing.every((row) => row.count === 0)).toBe(true);
});

test('reuses cached statistics per account and options, supports ETags, and invalidates after metadata or membership writes', async () => {
	const { eq, and } = await import('drizzle-orm');
	const { fileMetadata } = await import('@/db/schema/files.ts');
	const { folders, filesToFolders } = await import('@/db/schema/folders.ts');
	const { tags, filesToTags } = await import('@/db/schema/tags.ts');
	const libraryStatistics = await import('@/util/libraryStatistics.ts');
	const calculate = vi.spyOn(libraryStatistics, 'getLibraryStatistics');
	const metadata = db.select().from(fileMetadata).where(eq(fileMetadata.uuid, 'metadata-landscape')).get()!;
	const folder = db.select().from(folders).where(eq(folders.uuid, 'empty')).get()!;
	const tag = db.select().from(tags).where(eq(tags.uuid, 'empty')).get()!;
	const headers = { cookie: cookieHeader };
	const url = '/api/v1/statistics?topLimit=3';
	try {
		const first = await app.inject({ url, headers });
		expect(first.statusCode, first.body).toBe(200);
		const second = await app.inject({ url, headers });
		expect(second.body).toBe(first.body);
		expect(calculate).toHaveBeenCalledTimes(1);
		expect(first.headers.etag).toBeTypeOf('string');
		const unchanged = await app.inject({ url, headers: { ...headers, 'if-none-match': first.headers.etag } });
		expect(unchanged.statusCode).toBe(304);
		expect(calculate).toHaveBeenCalledTimes(1);
		expect((await statistics('?topLimit=4')).largestFiles).toHaveLength(4);
		expect(calculate).toHaveBeenCalledTimes(2);
		const other = await app.inject({ url, headers: { cookie: emptyCookie, 'if-none-match': first.headers.etag } });
		expect(other.statusCode).toBe(200);
		expect(statisticsGetResponseSchema.parse(other.json()).summary.totalFiles).toBe(0);
		expect(calculate).toHaveBeenCalledTimes(3);
		const anonymous = await app.inject({ url, headers: { 'if-none-match': first.headers.etag } });
		expect(anonymous.statusCode).toBe(401);
		expect(calculate).toHaveBeenCalledTimes(3);

		db.update(fileMetadata)
			.set({ size: metadata.size + 1 })
			.where(eq(fileMetadata.id, metadata.id))
			.run();
		const changed = await app.inject({ url, headers: { ...headers, 'if-none-match': first.headers.etag } });
		expect(changed.statusCode).toBe(200);
		expect(changed.headers.etag).not.toBe(first.headers.etag);
		expect(statisticsGetResponseSchema.parse(changed.json()).summary.totalBytes).toBe(1_286);
		expect(calculate).toHaveBeenCalledTimes(4);
		db.insert(filesToFolders).values({ file_id: metadata.file_id, folder_id: folder.id }).run();
		expect(
			statisticsGetResponseSchema.parse((await app.inject({ url, headers })).json()).organization.folders.populated,
		).toBe(3);
		expect(calculate).toHaveBeenCalledTimes(5);
		db.insert(filesToTags).values({ file_id: metadata.file_id, tag_id: tag.id }).run();
		expect(
			statisticsGetResponseSchema.parse((await app.inject({ url, headers })).json()).organization.tags.populated,
		).toBe(3);
		expect(calculate).toHaveBeenCalledTimes(6);
	} finally {
		calculate.mockRestore();
		db.update(fileMetadata).set({ size: metadata.size }).where(eq(fileMetadata.id, metadata.id)).run();
		db.delete(filesToFolders)
			.where(and(eq(filesToFolders.file_id, metadata.file_id), eq(filesToFolders.folder_id, folder.id)))
			.run();
		db.delete(filesToTags)
			.where(and(eq(filesToTags.file_id, metadata.file_id), eq(filesToTags.tag_id, tag.id)))
			.run();
	}
});

test('covers inventories beyond listing limits, preserves large byte counts, and reflects deletions immediately', async () => {
	const { eq } = await import('drizzle-orm');
	const { users } = await import('@/db/schema/users.ts');
	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const owner = db
		.insert(users)
		.values({ uuid: 'large-owner', username: 'large_owner', password: 'hash' })
		.returning()
		.get()!;
	let largestId = 0;
	db.transaction((tx) => {
		for (let index = 0; index < 1_005; index++) {
			const uuid = `large-${index}`;
			const file = tx
				.insert(files)
				.values({
					uuid,
					identifier: uuid,
					filename: `${uuid}.dat`,
					path: join(directory, uuid),
					user_id: owner.id,
					created_at: new Date('2026-10-01T00:00:00Z'),
				})
				.returning()
				.get()!;
			if (index === 0) largestId = file.id;
			tx.insert(fileMetadata)
				.values({
					file_id: file.id,
					uuid: `metadata-${uuid}`,
					original_filename: `${uuid}.dat`,
					size: index === 0 ? 6_000_000_000 : 1,
					hash: uuid,
				})
				.run();
		}
	});
	const { createSession } = await import('@/services/session.ts');
	const headers = { cookie: `${SESSION_COOKIE_NAME}=${createSession(owner.id, null, null)!.token}` };
	const response = await app.inject({ url: '/api/v1/statistics?topLimit=1', headers });
	expect(response.statusCode, response.body).toBe(200);
	const result = statisticsGetResponseSchema.parse(response.json());
	expect(result.summary.totalFiles).toBe(1_005);
	expect(result.summary.totalBytes).toBe(6_000_001_004);
	expect(result.largestFiles).toHaveLength(1);
	expect(result.largestFiles[0]?.size).toBe(6_000_000_000);
	expect(result.uploads.byDay).toEqual([{ period: '2026-10-01', count: 1_005, bytes: 6_000_001_004 }]);
	db.delete(files).where(eq(files.id, largestId)).run();
	const updated = await app.inject({ url: '/api/v1/statistics?topLimit=1', headers });
	expect(updated.statusCode, updated.body).toBe(200);
	expect(statisticsGetResponseSchema.parse(updated.json()).summary.totalBytes).toBe(1_004);
});
