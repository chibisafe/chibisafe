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
const directory = mkdtempSync(join(tmpdir(), 'files-api-keys-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let ownerCookie: string;
let otherCookie: string;
const path = '/api/v1/users/me/api-keys';
beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const owner = db.insert(users).values({ uuid: 'owner', username: 'owner', password: 'hash' }).returning().get()!;
	const other = db.insert(users).values({ uuid: 'other', username: 'other', password: 'hash' }).returning().get()!;
	assignAppRoleToUser(owner.id, (await ensureAdminAppRole()).id);
	ownerCookie = `${SESSION_COOKIE_NAME}=${createSession(owner.id, null, null)!.token}`;
	otherCookie = `${SESSION_COOKIE_NAME}=${createSession(other.id, null, null)!.token}`;
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/users/apiKeys.ts')).default);
	await app.register(async (scope) => {
		await scope.register((await import('@/middlewares/auth.ts')).authMiddleware);
		scope.get('/permissions', async (request) => request.permissions);
	});
	await app.ready();
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});
const request = (
	method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
	url = path,
	payload?: object,
	cookieValue = ownerCookie,
) => app.inject({ method, url, payload, headers: { cookie: cookieValue } });
const access = (key: string) => app.inject({ method: 'GET', url: '/permissions', headers: { 'x-api-key': key } });
async function create(body: object = {}) {
	const response = await request('POST', path, { name: 'Integration', ...body });
	expect(response.statusCode, response.body).toBe(200);
	expect(response.headers['cache-control']).toContain('no-store');
	return response.json<{
		id: string;
		key: string;
		expiresAt: string | null;
		inheritsPermissions: boolean;
		scope: string[];
	}>();
}
test('creation returns the usable secret once; storage and subsequent responses do not expose it', async () => {
	const key = await create({ metadata: { integration: 'backup' } });
	expect(key.key).toMatch(/^files_[a-f0-9]{64}$/);
	expect((await access(key.key)).statusCode).toBe(200);
	const { apiKeys } = await import('@/db/schema/apiKeys.ts');
	const { hashApiKey } = await import('@/services/apiKey.ts');
	const stored = db.select().from(apiKeys).where(eq(apiKeys.uuid, key.id)).get()!;
	expect(stored.key).toBe(hashApiKey(key.key));
	for (const response of [await request('GET'), await request('PATCH', `${path}/${key.id}`, { name: 'Renamed' })]) {
		expect(response.statusCode).toBe(200);
		expect(response.body).not.toContain(key.key);
		expect(response.body).not.toContain(stored.key);
		expect(response.headers['cache-control']).toContain('no-store');
	}
});
test('empty scope and inheritance remain distinct, editable, and enforced', async () => {
	const key = await create({ scope: [], expiresIn: 86_400_000 });
	expect(key.inheritsPermissions).toBe(false);
	expect((await access(key.key)).json().canUploadFiles).toBe(false);
	const renamed = (await request('PATCH', `${path}/${key.id}`, { name: 'Preserved' })).json();
	expect(renamed.expiresAt).toBe(key.expiresAt);
	expect(renamed.scope).toEqual([]);
	expect(renamed.inheritsPermissions).toBe(false);
	const inherited = await request('PATCH', `${path}/${key.id}`, { scope: null });
	expect(inherited.json().inheritsPermissions).toBe(true);
	expect((await access(key.key)).json().canUploadFiles).toBe(true);
	await request('PATCH', `${path}/${key.id}`, { scope: ['canUploadFiles'] });
	expect((await access(key.key)).json()).toMatchObject({ canUploadFiles: true, canManageUsers: false });
	expect((await create()).inheritsPermissions).toBe(true);
});
test('management requires a session and keys are isolated by owner', async () => {
	const key = await create();
	for (const method of ['GET', 'POST', 'PATCH', 'DELETE'] as const) {
		const url = method === 'PATCH' || method === 'DELETE' ? `${path}/${key.id}` : path;
		const payload = method === 'POST' || method === 'PATCH' ? { name: 'Attack' } : undefined;
		for (const cookieValue of ['', ownerCookie]) {
			expect(
				(await app.inject({ method, url, payload, headers: { 'x-api-key': key.key, cookie: cookieValue } })).statusCode,
			).toBe(401);
		}
	}
	expect((await app.inject({ method: 'GET', url: path })).statusCode).toBe(401);
	expect((await request('GET', path, undefined, otherCookie)).json().count).toBe(0);
	expect((await request('PATCH', `${path}/${key.id}`, { name: 'Attack' }, otherCookie)).statusCode).toBe(404);
	await request('DELETE', `${path}/${key.id}`, undefined, otherCookie);
	expect((await access(key.key)).statusCode).toBe(200);
});
test('disabled, expired, and revoked keys lose access; renewal and enabling restore it', async () => {
	const key = await create();
	await request('PATCH', `${path}/${key.id}`, { enabled: false });
	expect((await access(key.key)).statusCode).toBe(401);
	await request('PATCH', `${path}/${key.id}`, { enabled: true });
	expect((await access(key.key)).statusCode).toBe(200);
	const { apiKeys } = await import('@/db/schema/apiKeys.ts');
	db.update(apiKeys)
		.set({ expires_at: new Date(Date.now() - 1000) })
		.where(eq(apiKeys.uuid, key.id))
		.run();
	expect((await access(key.key)).statusCode).toBe(401);
	await request('PATCH', `${path}/${key.id}`, { expiresIn: null });
	expect((await access(key.key)).statusCode).toBe(200);
	expect((await request('DELETE', `${path}/${key.id}`)).statusCode).toBe(204);
	expect((await access(key.key)).statusCode).toBe(401);
});
test('pagination has deterministic ordering without duplicate rows', async () => {
	const first = await create();
	const second = await create();
	expect((await request('GET', `${path}?limit=1&offset=0`)).json().results[0].id).toBe(second.id);
	expect((await request('GET', `${path}?limit=1&offset=1`)).json().results[0].id).toBe(first.id);
});

test('requested capabilities never grant permissions the account does not hold', async () => {
	const response = await request('POST', path, { name: 'Restricted', scope: ['canManageUsers'] }, otherCookie);
	expect(response.statusCode).toBe(200);
	const permissions = (await access(response.json<{ key: string }>().key)).json();
	expect(permissions.canManageUsers).toBe(false);
});
