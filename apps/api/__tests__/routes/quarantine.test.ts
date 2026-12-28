import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import { eq } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';
const storage = vi.hoisted(() => ({
	moveStoredFile: vi.fn(async () => {}),
	removeThumbnails: vi.fn(async () => {}),
	openStoredFile: vi.fn(async () => Readable.from(['file contents'])),
}));
vi.mock('@/util/fileStorage.ts', () => storage);
vi.mock('@/util/generateThumbnails.ts', () => ({ generateThumbnails: vi.fn(async () => {}) }));
const directory = mkdtempSync(join(tmpdir(), 'files-quarantine-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let adminCookie: string;
let memberCookie: string;
let ownerCookie: string;
let ownerId: number;
beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const admin = db.insert(users).values({ uuid: 'admin', username: 'admin', password: 'hash' }).returning().get()!;
	const member = db.insert(users).values({ uuid: 'member', username: 'member', password: 'hash' }).returning().get()!;
	const owner = db.insert(users).values({ uuid: 'owner', username: 'owner', password: 'hash' }).returning().get()!;
	ownerId = owner.id;
	assignAppRoleToUser(admin.id, (await ensureAdminAppRole()).id);
	adminCookie = `${SESSION_COOKIE_NAME}=${createSession(admin.id, null, null)!.token}`;
	memberCookie = `${SESSION_COOKIE_NAME}=${createSession(member.id, null, null)!.token}`;
	ownerCookie = `${SESSION_COOKIE_NAME}=${createSession(owner.id, null, null)!.token}`;
	app = fastify();
	app.setErrorHandler((error, _request, reply) => {
		const e = error as { statusCode?: number; message: string };
		return reply.status(e.statusCode ?? 500).send({ message: e.message });
	});
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/files/root.ts')).default);
	await app.register((await import('@/routes/v1/files/quarantine.ts')).default);
	await app.register((await import('@/routes/v1/files/bulkQuarantineFiles.ts')).default);
	await app.register((await import('@/routes/v1/files.ts')).default);
	await app.register((await import('@/routes/v1/folders.ts')).default);
	await app.register((await import('@/routes/v1/tags.ts')).default);
	await app.ready();
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});
async function seed(uuid: string) {
	const { files } = await import('@/db/schema/files.ts');
	return db
		.insert(files)
		.values({ uuid, user_id: ownerId, identifier: uuid, filename: `${uuid}.txt`, path: `uploads/custom/${uuid}.txt` })
		.returning()
		.get()!;
}
const post = (url: string, payload: object, cookieValue = adminCookie) =>
	app.inject({ method: 'POST', url, payload, headers: { cookie: cookieValue } });
test('quarantine requires Manage all files even for an owner', async () => {
	await seed('protected');
	storage.moveStoredFile.mockClear();
	expect((await post('/api/v1/files/bulk-quarantine', { uuids: ['protected'] }, memberCookie)).statusCode).toBe(403);
	expect((await post('/api/v1/files/bulk-quarantine', { uuids: ['protected'] }, ownerCookie)).statusCode).toBe(403);
	expect((await post('/api/v1/files/protected/quarantine', {}, ownerCookie)).statusCode).toBe(403);
	expect((await post('/api/v1/files/bulk-quarantine', { uuids: ['protected', 'missing'] })).statusCode).toBe(404);
	expect(storage.moveStoredFile).not.toHaveBeenCalled();
	expect((await post('/api/v1/files/protected/quarantine', {}, '')).statusCode).toBe(401);
});
test('managers can quarantine and restore a file without metadata using its stored path', async () => {
	await seed('restore');
	const result = await post('/api/v1/files/restore/quarantine', { reason: 'Review needed' });
	expect(result.statusCode).toBe(200);
	expect(result.json().reason).toBe('Review needed');
	expect(storage.moveStoredFile).toHaveBeenLastCalledWith(
		'../../uploads/custom/restore.txt',
		expect.stringContaining('../../uploads/quarantine/'),
	);
	expect(
		(await app.inject({ method: 'DELETE', url: '/api/v1/files/restore/quarantine', headers: { cookie: memberCookie } }))
			.statusCode,
	).toBe(403);
	expect(
		(await app.inject({ method: 'DELETE', url: '/api/v1/files/restore/quarantine', headers: { cookie: ownerCookie } }))
			.statusCode,
	).toBe(403);
	expect(
		(await app.inject({ method: 'DELETE', url: '/api/v1/files/restore/quarantine', headers: { cookie: adminCookie } }))
			.statusCode,
	).toBe(204);
	expect(storage.moveStoredFile).toHaveBeenLastCalledWith(
		expect.stringContaining('../../uploads/quarantine/'),
		'../../uploads/custom/restore.txt',
	);
	expect(
		(await app.inject({ method: 'DELETE', url: '/api/v1/files/restore/quarantine', headers: { cookie: adminCookie } }))
			.statusCode,
	).toBe(400);
	const { auditLogs } = await import('@/db/schema/auditLogs.ts');
	const events = db.select().from(auditLogs).where(eq(auditLogs.target_uuid, 'restore')).all();
	expect(events.map((event) => event.action)).toEqual(['file.quarantined', 'file.restored']);
});
test('bulk quarantine and restore are retryable and invalidate manager lists', async () => {
	await seed('bulk');
	const list = () =>
		app.inject({ method: 'GET', url: '/api/v1/files?quarantine=true&scope=all', headers: { cookie: adminCookie } });
	const before = (await list()).json().count;
	expect((await post('/api/v1/files/bulk-quarantine', { uuids: ['bulk', 'bulk'] })).statusCode).toBe(204);
	expect((await list()).json().count).toBe(before + 1);
	expect((await post('/api/v1/files/bulk-quarantine', { uuids: ['bulk'] })).statusCode).toBe(204);
	expect((await post('/api/v1/files/bulk-unquarantine', { uuids: ['bulk'] })).statusCode).toBe(204);
	expect((await list()).json().count).toBe(before);
	expect((await post('/api/v1/files/bulk-unquarantine', { uuids: ['bulk'] })).statusCode).toBe(204);
});
test('failed file moves do not create a quarantine record', async () => {
	const file = await seed('failed');
	storage.moveStoredFile.mockRejectedValueOnce(new Error('Disk unavailable'));
	expect((await post('/api/v1/files/failed/quarantine', {})).statusCode).toBe(500);
	const { quarantineFiles } = await import('@/db/schema/files.ts');
	expect(db.select().from(quarantineFiles).where(eq(quarantineFiles.file_id, file.id)).get()).toBeUndefined();
});

test('partial bulk failures invalidate completed changes and can be retried', async () => {
	await seed('partial-a');
	await seed('partial-b');
	const list = () =>
		app.inject({ method: 'GET', url: '/api/v1/files?quarantine=true&scope=all', headers: { cookie: adminCookie } });
	const before = (await list()).json().count;
	storage.moveStoredFile.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Disk unavailable'));
	expect((await post('/api/v1/files/bulk-quarantine', { uuids: ['partial-a', 'partial-b'] })).statusCode).toBe(500);
	expect((await list()).json().count).toBe(before + 1);
	expect((await post('/api/v1/files/bulk-quarantine', { uuids: ['partial-a', 'partial-b'] })).statusCode).toBe(204);
	expect((await list()).json().count).toBe(before + 2);
});

test('ordinary accounts cannot list or restore quarantined files', async () => {
	const response = await app.inject({
		method: 'GET',
		url: '/api/v1/files?quarantine=true&scope=all',
		headers: { cookie: memberCookie },
	});
	expect(response.statusCode).toBe(403);
	expect((await post('/api/v1/files/bulk-unquarantine', { uuids: ['partial-a'] }, memberCookie)).statusCode).toBe(403);
	expect((await post('/api/v1/files/bulk-unquarantine', { uuids: ['partial-a'] }, ownerCookie)).statusCode).toBe(403);
});

test('quarantine excludes collection covers and expires ZIPs while retaining membership', async () => {
	const file = await seed('cover');
	const { fileMetadata } = await import('@/db/schema/files.ts');
	const { folders, filesToFolders, usersToFolders } = await import('@/db/schema/folders.ts');
	const { tags, filesToTags } = await import('@/db/schema/tags.ts');
	db.insert(fileMetadata)
		.values({
			file_id: file.id,
			uuid: 'cover-meta',
			original_filename: 'cover.png',
			mime_type: 'image/png',
			size: 1,
			hash: 'cover-hash',
		})
		.run();
	const folder = db
		.insert(folders)
		.values({ uuid: 'cover-folder', user_id: ownerId, name: 'Cover folder', zipped_at: new Date() })
		.returning()
		.get()!;
	db.insert(filesToFolders).values({ file_id: file.id, folder_id: folder.id }).run();
	db.insert(usersToFolders).values({ user_id: ownerId, folder_id: folder.id }).run();
	const tag = db.insert(tags).values({ uuid: 'cover-tag', user_id: ownerId, name: 'Cover tag' }).returning().get()!;
	db.insert(filesToTags).values({ file_id: file.id, tag_id: tag.id }).run();
	const get = (collection: string) =>
		app.inject({ method: 'GET', url: `/api/v1/${collection}`, headers: { cookie: ownerCookie } });
	expect((await get('folders')).json().results[0].coverImage.uuid).toBe(file.uuid);
	expect((await get('tags')).json().results[0].coverImage.uuid).toBe(file.uuid);
	expect((await post('/api/v1/files/cover/quarantine', {})).statusCode).toBe(200);
	for (const collection of ['folders', 'tags']) {
		const result = (await get(collection)).json().results[0];
		expect(result.coverImage).toBeNull();
		expect(result.filesCount).toBe(1);
	}
	expect(db.select().from(folders).where(eq(folders.id, folder.id)).get()!.zipped_at).toBeNull();
});

test('owners and file managers can download files until quarantined', async () => {
	await seed('archive');
	const download = (session: string) =>
		app.inject({ method: 'GET', url: '/api/v1/files/archive/download', headers: { cookie: session } });
	expect((await download(memberCookie)).statusCode).toBe(404);
	for (const session of [ownerCookie, adminCookie]) {
		const response = await download(session);
		expect(response.statusCode).toBe(200);
		expect(response.body).toBe('file contents');
		expect(response.headers['content-disposition']).toContain('filename="archive.txt"');
	}
	expect((await post('/api/v1/files/archive/quarantine', {})).statusCode).toBe(200);
	for (const session of [ownerCookie, adminCookie]) {
		expect((await download(session)).statusCode).toBe(400);
	}
	expect(storage.openStoredFile).toHaveBeenCalledTimes(2);
});
