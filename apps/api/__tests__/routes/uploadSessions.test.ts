import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import { eq } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';
const storage = vi.hoisted(() => ({ cleanupChunks: vi.fn(async () => {}) }));
vi.mock('@/util/processFile.ts', () => ({
	...storage,
	assembleChunks: vi.fn(),
	finalizeUpload: vi.fn(),
	resolveUploadTargets: vi.fn(),
	schedulePostProcessing: vi.fn(),
	UploadTargetAccessError: class extends Error {},
}));
const directory = mkdtempSync(join(tmpdir(), 'files-upload-sessions-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let sessions: (typeof import('@/db/schema/files.ts'))['uploadSessions'];
let headers: { cookie: string };
beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	({ uploadSessions: sessions } = await import('@/db/schema/files.ts'));
	const { createSession } = await import('@/services/session.ts');
	const owner = db.insert(users).values({ uuid: 'owner', username: 'owner', password: 'hash' }).returning().get()!;
	const other = db.insert(users).values({ uuid: 'other', username: 'other', password: 'hash' }).returning().get()!;
	headers = { cookie: `${SESSION_COOKIE_NAME}=${createSession(owner.id, null, null)!.token}` };
	for (const status of ['pending', 'assembling', 'completed', 'failed'])
		db.insert(sessions)
			.values({
				uuid: status,
				user_id: owner.id,
				original_filename: 'test.txt',
				total_size: 16,
				chunk_size: 8,
				total_chunks: 2,
				status,
				expires_at: new Date(Date.now() + 60000),
			})
			.run();
	db.insert(sessions)
		.values({
			uuid: 'foreign',
			user_id: other.id,
			original_filename: 'test.txt',
			total_size: 16,
			chunk_size: 8,
			total_chunks: 2,
			status: 'pending',
			expires_at: new Date(Date.now() + 60000),
		})
		.run();
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/uploadSessions.ts')).default);
	await app.ready();
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});
test('returns uncached session state and hides other users sessions', async () => {
	const response = await app.inject({ method: 'GET', url: '/api/v1/upload-sessions/pending', headers });
	expect(response.statusCode).toBe(200);
	expect(response.headers['cache-control']).toContain('no-store');
	expect((await app.inject({ method: 'GET', url: '/api/v1/upload-sessions/foreign', headers })).statusCode).toBe(404);
	expect((await app.inject({ method: 'DELETE', url: '/api/v1/upload-sessions/foreign', headers })).statusCode).toBe(
		404,
	);
});
test('refuses cancellation once processing starts or completes', async () => {
	for (const status of ['assembling', 'completed']) {
		expect((await app.inject({ method: 'DELETE', url: `/api/v1/upload-sessions/${status}`, headers })).statusCode).toBe(
			400,
		);
		expect(db.select().from(sessions).where(eq(sessions.uuid, status)).get()?.status).toBe(status);
	}
	expect(storage.cleanupChunks).not.toHaveBeenCalled();
});
test('cancels pending and failed sessions and removes stored chunks', async () => {
	for (const status of ['pending', 'failed']) {
		expect((await app.inject({ method: 'DELETE', url: `/api/v1/upload-sessions/${status}`, headers })).statusCode).toBe(
			204,
		);
		expect(storage.cleanupChunks).toHaveBeenCalledWith(status);
		expect(db.select().from(sessions).where(eq(sessions.uuid, status)).get()).toBeUndefined();
	}
});

test('staging reservations count against the account quota before additional files are written', async () => {
	const { roles, rolesToUsers } = await import('@/db/schema/roles.ts');
	const { users } = await import('@/db/schema/users.ts');
	const user = db.select().from(users).where(eq(users.uuid, 'owner')).get()!;
	const role = db
		.insert(roles)
		.values({ uuid: 'upload-role', name: 'upload-role', can_upload_files: true, storage_quota: 24 })
		.returning()
		.get()!;
	db.insert(rolesToUsers).values({ user_id: user.id, role_id: role.id }).run();
	const result = await app.inject({
		method: 'POST',
		url: '/api/v1/upload-sessions',
		headers,
		payload: { filename: 'sample.txt', chunkSize: 4, totalSize: 12 },
	});
	expect(result.statusCode).toBe(400);
	expect(result.json().message).toContain('quota');
});
