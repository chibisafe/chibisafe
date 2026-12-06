import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';

test('configures storage through the admin API and protects credentials and the current bucket', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'files-storage-settings-'));
	vi.stubEnv('DATABASE_FILE', join(directory, 'test.db'));
	vi.stubEnv('UPLOAD_STORAGE', 'local');
	vi.stubEnv('S3_BUCKET', undefined);
	vi.stubEnv('S3_ENDPOINT', undefined);
	const { db } = await import('@/db/db.ts');
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { buildApp } = await import('@/app.ts');
	const app = await buildApp();
	try {
		const { auditLogs } = await import('@/db/schema/auditLogs.ts');
		const { files } = await import('@/db/schema/files.ts');
		const { users } = await import('@/db/schema/users.ts');
		const { assignAppRoleToUser, ensureAdminAppRole } = await import('@/services/role.ts');
		const { createSession } = await import('@/services/session.ts');
		const { SESSION_COOKIE_NAME } = await import('@/util/cookie.ts');
		const { reserveStoredPath } = await import('@/util/uploadStorageSettings.ts');
		const admin = db.insert(users).values({ uuid: 'admin', username: 'admin', password: 'hash' }).returning().get()!;
		assignAppRoleToUser(admin.id, (await ensureAdminAppRole()).id);
		const headers = { cookie: `${SESSION_COOKIE_NAME}=${createSession(admin.id, null, null)!.token}` };
		const url = '/api/v1/settings/upload-storage';
		const get = async () => app.inject({ url, headers });
		const patch = async (payload: object) => app.inject({ method: 'PATCH', url, headers, payload });

		expect((await app.inject({ url })).statusCode).toBe(401);
		expect((await app.inject({ method: 'PATCH', url, payload: { mode: 's3' } })).statusCode).toBe(401);
		expect((await get()).json()).toEqual({ mode: 'local', source: 'environment', s3: null });
		expect((await patch({ mode: 's3' })).statusCode).toBe(400);
		const endpoint = 'http://bucket.example.test:9000';
		const credentials = { accessKeyId: 'private-test-key', secretAccessKey: 'private-test-secret' };
		expect((await patch({ mode: 's3', s3: { bucket: 'files', endpoint } })).statusCode).toBe(400);
		expect((await patch({ mode: 's3', s3: { bucket: 'files', endpoint, credentials } })).statusCode).toBe(204);
		const active = await get();
		expect(active.json()).toMatchObject({
			mode: 's3',
			source: 'api',
			s3: { bucket: 'files', endpoint, credentialSource: 'api', storeThumbnails: false },
		});
		expect((await patch({ s3: { storeThumbnails: true } })).statusCode).toBe(204);
		expect((await patch({ s3: { prefix: 'uploads' } })).statusCode).toBe(204);
		expect((await get()).json().s3).toMatchObject({ storeThumbnails: true, prefix: 'uploads' });
		expect(active.json().s3).not.toHaveProperty('credentials');
		expect(active.headers['cache-control']).toContain('no-store');
		expect((await app.inject({ url: '/api/v1/settings', headers })).json()).not.toHaveProperty('uploadStorage');
		for (const { metadata } of db.select({ metadata: auditLogs.metadata }).from(auditLogs).all()) {
			expect(metadata).not.toContain(credentials.accessKeyId);
			expect(metadata).not.toContain(credentials.secretAccessKey);
		}
		{
			using pending = reserveStoredPath('pending', 'test.txt');
			expect(pending.path).toBe('s3/uploads/pending/test.txt');
			expect((await patch({ s3: { bucket: 'other' } })).statusCode).toBe(409);
		}
		db.insert(files)
			.values({ uuid: 'existing', identifier: 'existing', filename: 'existing.txt', path: 's3/existing/existing.txt' })
			.run();
		expect((await patch({ mode: 'local', s3: null })).statusCode).toBe(409);
		expect((await patch({ mode: 'local' })).statusCode).toBe(204);
		expect((await get()).json()).toMatchObject({ mode: 'local', s3: { bucket: 'files', credentialSource: 'api' } });
		using next = reserveStoredPath('next', 'test.txt');
		expect(next.path).toBe('uploads/test.txt');
	} finally {
		await app.close();
		vi.unstubAllEnvs();
		await rm(directory, { recursive: true, force: true });
	}
});
