import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import type { buildApp } from '@/app.ts';
import { migrate } from '@/db/runMigrations.ts';
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-cors-'));
const trustedOrigin = 'https://files.example.com';
let app: Awaited<ReturnType<typeof buildApp>>;
let apiKey: string;
let sessionCookie: string;
let restrictedKey: string;
let uploadedFilename: string | undefined;

beforeAll(async () => {
	vi.stubEnv('DATABASE_FILE', join(directory, 'test.db'));
	vi.stubEnv('TRUSTED_ORIGINS', trustedOrigin);
	const { db } = await import('@/db/db.ts');
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const { createSession } = await import('@/services/session.ts');
	const { createApiKey } = await import('@/services/apiKey.ts');
	const { assignDefaultAppRoleToUser } = await import('@/services/role.ts');
	const user = db.insert(users).values({ uuid: 'uploader', username: 'uploader', password: 'hash' }).returning().get()!;
	await assignDefaultAppRoleToUser(user.id);
	apiKey = createApiKey(user.id, {}).plainText;
	restrictedKey = createApiKey(user.id, { permissions: JSON.stringify({ app: [] }) }).plainText;
	sessionCookie = `${SESSION_COOKIE_NAME}=${createSession(user.id, null, null).token}`;
	mkdirSync('../../uploads/tmp', { recursive: true });
	app = await (await import('@/app.ts')).buildApp();
});

afterAll(async () => {
	if (uploadedFilename) rmSync(`../../uploads/${uploadedFilename}`, { force: true });
	await app?.close();
	rmSync(directory, { recursive: true, force: true });
	vi.unstubAllEnvs();
});

test('third-party upload preflights succeed without credentials or an API key value', async () => {
	const response = await app.inject({
		method: 'OPTIONS',
		url: '/api/v1/upload',
		headers: {
			origin: 'https://www.pixiv.net',
			'access-control-request-method': 'POST',
			'access-control-request-headers': 'X-API-Key, Content-Type, Chibi-Folder-Uuid, Chibi-Tag-Uuid',
		},
	});
	expect(response.statusCode, response.body).toBe(204);
	expect(response.headers['access-control-allow-origin']).toBe('*');
	expect(response.headers['access-control-allow-credentials']).toBeUndefined();
	expect(response.headers['access-control-allow-methods']).toContain('POST');
	expect(response.headers['access-control-allow-headers']).toContain('x-api-key');
	expect(response.headers['access-control-allow-headers']).toContain('chibi-folder-uuid');
	expect(response.headers['access-control-allow-headers']).toContain('chibi-tag-uuid');
});

test('API keys authenticate from arbitrary website and extension origins', async () => {
	for (const origin of ['https://www.pixiv.net', 'chrome-extension://custom-id', 'moz-extension://random-id', 'null']) {
		const response = await app.inject({ url: '/api/v1/users/me', headers: { origin, 'x-api-key': apiKey } });
		expect(response.statusCode, response.body).toBe(200);
		expect(response.json()).toMatchObject({ uuid: 'uploader' });
		expect(response.headers['access-control-allow-origin']).toBe('*');
		expect(response.headers['access-control-allow-credentials']).toBeUndefined();
		expect(response.headers.vary).toContain('Origin');
	}
});

test('third-party multipart uploads succeed with an upload key and still enforce its permissions', async () => {
	const content = `Extension upload ${directory}`;
	const payload = `--cors-test\r\nContent-Disposition: form-data; name="file"; filename="extension.txt"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--cors-test--\r\n`;
	const headers = { origin: 'https://www.pixiv.net', 'content-type': 'multipart/form-data; boundary=cors-test' };
	for (const key of [restrictedKey, 'invalid']) {
		const rejected = await app.inject({
			method: 'POST',
			url: '/api/v1/upload',
			headers: { ...headers, 'x-api-key': key },
			payload,
		});
		expect(rejected.statusCode, rejected.body).toBe(401);
	}
	const response = await app.inject({
		method: 'POST',
		url: '/api/v1/upload',
		headers: { ...headers, 'x-api-key': apiKey },
		payload,
	});
	expect(response.statusCode, response.body).toBe(201);
	const result = response.json<{ filename: string }>();
	uploadedFilename = result.filename;
	expect(readFileSync(`../../uploads/${result.filename}`, 'utf8')).toBe(content);
	expect(response.headers['access-control-allow-origin']).toBe('*');
	expect(response.headers['access-control-allow-credentials']).toBeUndefined();
});

test('unknown origins still need valid authentication and public discovery remains accessible', async () => {
	const origin = 'https://third-party.example';
	for (const headers of [{ origin }, { origin, 'x-api-key': 'invalid' }]) {
		const response = await app.inject({ url: '/api/v1/users/me', headers });
		expect(response.statusCode, response.body).toBe(401);
		expect(response.headers['access-control-allow-origin']).toBe('*');
	}
	const discovery = await app.inject({ url: '/api/version', headers: { origin } });
	expect(discovery.statusCode, discovery.body).toBe(404);
	expect(discovery.headers['access-control-allow-origin']).toBe('*');
});

test('unknown origins cannot read or mutate sessions even when an API key is also supplied', async () => {
	for (const cookie of [sessionCookie, `${ADMIN_SESSION_COOKIE_NAME}=admin-token`]) {
		for (const key of [undefined, apiKey, 'invalid']) {
			for (const url of ['/api/v1/users/me', '/api/v1/auth/logout']) {
				const response = await app.inject({
					method: url.endsWith('logout') ? 'POST' : 'GET',
					url,
					headers: { origin: 'https://untrusted.example', cookie, ...(key ? { 'x-api-key': key } : {}) },
				});
				expect(response.statusCode, response.body).toBe(403);
				expect(response.json()).toEqual({ message: 'Origin not allowed' });
				expect(response.headers['set-cookie']).toBeUndefined();
			}
		}
	}
	const session = await app.inject({
		url: '/api/v1/users/me',
		headers: { origin: trustedOrigin, cookie: sessionCookie },
	});
	expect(session.statusCode, session.body).toBe(200);
});

test('unknown origins cannot create sessions without a cookie', async () => {
	for (const url of [
		'/api/v1/auth/login?source=extension',
		'/api/v1/auth/register',
		'/api/v1/auth/passkey/login-options',
	]) {
		const response = await app.inject({
			method: 'POST',
			url,
			headers: { origin: 'https://untrusted.example' },
			payload: {},
		});
		expect(response.statusCode, response.body).toBe(403);
		expect(response.headers['set-cookie']).toBeUndefined();
	}
});

test('trusted browser sessions and clients without an Origin header retain access', async () => {
	for (const origin of [trustedOrigin, undefined]) {
		for (const credentials of [{ cookie: sessionCookie }, { 'x-api-key': apiKey }]) {
			const response = await app.inject({
				url: '/api/v1/users/me',
				headers: { ...credentials, ...(origin ? { origin } : {}) },
			});
			expect(response.statusCode, response.body).toBe(200);
			if (origin) {
				expect(response.headers['access-control-allow-origin']).toBe(trustedOrigin);
				expect(response.headers['access-control-allow-credentials']).toBe('true');
			}
		}
	}
});
