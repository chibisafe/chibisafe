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
const directory = mkdtempSync(join(tmpdir(), 'files-audit-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let adminCookie: string;
let memberCookie: string;
let key: { id: number; uuid: string; plainText: string };
let actorId: number;
beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const admin = db.insert(users).values({ uuid: 'admin', username: 'admin', password: 'hash' }).returning().get()!;
	const member = db.insert(users).values({ uuid: 'member', username: 'member', password: 'hash' }).returning().get()!;
	actorId = member.id;
	assignAppRoleToUser(admin.id, (await ensureAdminAppRole()).id);
	adminCookie = `${SESSION_COOKIE_NAME}=${createSession(admin.id, null, null)!.token}`;
	memberCookie = `${SESSION_COOKIE_NAME}=${createSession(member.id, null, null)!.token}`;
	const { createApiKey } = await import('@/services/apiKey.ts');
	key = createApiKey(member.id, { name: 'Automation' });
	const { auditLogs } = await import('@/db/schema/auditLogs.ts');
	db.insert(auditLogs)
		.values([
			{
				uuid: 'start',
				action: 'user.created',
				actor_auth_method: 'session',
				actor_user_id: admin.id,
				target_type: 'user',
				target_uuid: 'member',
				created_at: new Date('2026-09-01T00:00:00.000Z'),
			},
			{
				uuid: 'key-event',
				action: 'role.updated',
				actor_auth_method: 'api_key',
				actor_user_id: member.id,
				actor_api_key_id: key.id,
				target_type: 'role',
				target_uuid: 'role',
				metadata: JSON.stringify({ note: '<script>alert(1)</script>' }),
				created_at: new Date('2026-09-01T23:59:59.999Z'),
			},
			{
				uuid: 'system-event',
				action: 'invite.created',
				actor_auth_method: 'system',
				target_type: 'invite',
				created_at: new Date('2026-09-02T00:00:00.000Z'),
			},
			{
				uuid: 'same-time',
				action: 'invite.revoked',
				actor_auth_method: 'session',
				actor_user_id: admin.id,
				target_type: 'invite',
				created_at: new Date('2026-09-02T00:00:00.000Z'),
			},
		])
		.run();
	app = fastify();
	app.setErrorHandler((error, _request, reply) => {
		const e = error as { statusCode?: number; message: string };
		return reply.status(e.statusCode ?? 500).send({ message: e.message });
	});
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/auditLogs.ts')).default);
	await app.ready();
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});
const get = (query = '', cookieValue = adminCookie) =>
	app.inject({ method: 'GET', url: `/api/v1/audit-logs${query}`, headers: { cookie: cookieValue } });
test('audit access requires management permission and responses are not cached', async () => {
	expect((await get('', '')).statusCode).toBe(401);
	expect((await get('', memberCookie)).statusCode).toBe(401);
	const response = await get();
	expect(response.statusCode, response.body).toBe(200);
	expect(response.headers['cache-control']).toContain('no-store');
	expect(response.json().count).toBe(4);
});
test('API-key events serialize public key identifiers without secrets, with stable pagination', async () => {
	const response = await get();
	expect(response.statusCode, response.body).toBe(200);
	expect(response.json().results.find((event: { uuid: string }) => event.uuid === 'key-event')).toMatchObject({
		actorApiKey: { id: key.uuid, name: 'Automation' },
		actorUser: { uuid: 'member' },
	});
	expect(response.body).not.toContain(key.plainText);
	expect((await get('?limit=1&offset=0')).json().results[0].uuid).toBe('same-time');
	expect((await get('?limit=1&offset=1')).json().results[0].uuid).toBe('system-event');
});
test('filters combine, include date boundaries, and keep counts in sync', async () => {
	const range = new URLSearchParams({ dateFrom: '2026-09-01T00:00:00.000Z', dateTo: '2026-09-01T23:59:59.999Z' });
	expect((await get(`?${range}`)).json().count).toBe(2);
	range.set('actorUuid', 'member');
	range.set('action', 'role.updated');
	range.set('targetType', 'role');
	const response = await get(`?${range}`);
	expect(response.json()).toMatchObject({ count: 1, results: [{ uuid: 'key-event' }] });
	range.set('targetType', 'user');
	expect((await get(`?${range}`)).json()).toMatchObject({ count: 0, results: [] });
	expect((await get('?dateFrom=2026-09-02T00:00:00Z&dateTo=2026-09-01T00:00:00Z')).statusCode).toBe(400);
	expect((await get('?action=unknown')).statusCode).toBe(400);
});
test('historical events survive deleted keys and users and retain system attribution', async () => {
	const { apiKeys } = await import('@/db/schema/apiKeys.ts');
	const { users } = await import('@/db/schema/users.ts');
	db.delete(apiKeys).where(eq(apiKeys.id, key.id)).run();
	db.delete(users).where(eq(users.id, actorId)).run();
	const response = await get();
	expect(response.statusCode, response.body).toBe(200);
	expect(response.json().results.find((event: { uuid: string }) => event.uuid === 'key-event')).toMatchObject({
		authMethod: 'api_key',
		actorApiKey: null,
		actorUser: null,
	});
	expect(response.json().results.find((event: { uuid: string }) => event.uuid === 'system-event')).toMatchObject({
		authMethod: 'system',
		actorUser: null,
	});
});

test('settings secrets are redacted in historical reads and new audit records', async () => {
	const { auditLogs } = await import('@/db/schema/auditLogs.ts');
	const { recordAuditLog } = await import('@/util/auditLogs.ts');
	db.insert(auditLogs)
		.values({
			uuid: 'historical-secret',
			action: 'settings.updated',
			actor_auth_method: 'system',
			metadata: JSON.stringify({ secret: { value: 'legacy-secret' }, registrationEnabled: { value: true } }),
		})
		.run();
	recordAuditLog({
		action: 'settings.updated',
		actorAuthMethod: 'system',
		metadata: { secret: { value: 'new-secret' } },
	});
	const response = await get('?action=settings.updated');
	expect(response.statusCode).toBe(200);
	expect(response.body).not.toContain('legacy-secret');
	expect(response.body).not.toContain('new-secret');
	expect(
		response.json().results.every((event: { metadata: { secret: string } }) => event.metadata.secret === '[redacted]'),
	).toBe(true);
	const stored = db.select().from(auditLogs).where(eq(auditLogs.action, 'settings.updated')).all();
	expect(
		stored.filter((row) => row.uuid !== 'historical-secret').every((row) => !row.metadata?.includes('new-secret')),
	).toBe(true);
});
