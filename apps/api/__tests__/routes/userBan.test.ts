import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import { eq } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-bans-'));
let app: FastifyInstance;
let baseUrl: string;
let db: (typeof import('@/db/db.ts'))['db'];
let users: (typeof import('@/db/schema/users.ts'))['users'];
let sessions: (typeof import('@/db/schema/users.ts'))['sessions'];
let roles: (typeof import('@/db/schema/roles.ts'))['roles'];
let rolesToUsers: (typeof import('@/db/schema/roles.ts'))['rolesToUsers'];
let service: typeof import('@/services/session.ts');
let keys: typeof import('@/services/apiKey.ts');
let adminId: number;
let targetId: number;
let otherId: number;
let token: string;
let adminRoleId: number;
let password: string;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ users, sessions } = await import('@/db/schema/users.ts'));
	({ roles, rolesToUsers } = await import('@/db/schema/roles.ts'));
	service = await import('@/services/session.ts');
	keys = await import('@/services/apiKey.ts');
	adminRoleId = (await (await import('@/services/role.ts')).ensureAdminAppRole()).id;
	password = await (await import('@/services/password.ts')).hashPassword('ban-test-password');
	app = fastify();
	app.setErrorHandler((error, _request, reply) => {
		const code =
			error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
		return reply.status(code).send({ message: error instanceof Error ? error.message : 'Request failed' });
	});
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register((await import('@fastify/sse')).default as never);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/users/ban.ts')).default);
	await app.register((await import('@/routes/v1/users/me.ts')).default);
	await app.register((await import('@/routes/v1/auth.ts')).default);
	await app.register((await import('@/routes/v1/sse.ts')).default);
	baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
});
beforeEach(() => {
	db.delete(sessions).run();
	db.delete(users).run();
	function add(uuid: string) {
		return db.insert(users).values({ uuid, username: uuid, password }).returning().get()!.id;
	}
	adminId = add('admin');
	targetId = add('target');
	otherId = add('other');
	db.insert(rolesToUsers).values({ user_id: adminId, role_id: adminRoleId }).run();
	token = service.createSession(adminId, null, null)!.token;
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});
const cookies = (value: string) => ({ [SESSION_COOKIE_NAME]: value });
const ban = (banned: boolean, uuid = 'target', session = token) =>
	app.inject({
		method: 'PATCH',
		url: `/api/v1/users/${uuid}`,
		cookies: cookies(session),
		payload: { banned },
	});
const me = (session: string) => app.inject({ url: '/api/v1/users/me', cookies: cookies(session) });

test('ban blocks sign-in and API keys, revokes incoming and outgoing impersonation, and unban requires fresh sessions', async () => {
	const target = service.createSession(targetId, null, null)!;
	const incoming = service.createImpersonationSession(
		adminId,
		targetId,
		service.createSession(adminId, null, null).id,
		null,
		null,
	)!;
	const outgoing = service.createImpersonationSession(
		targetId,
		otherId,
		service.createSession(targetId, null, null).id,
		null,
		null,
	)!;
	const other = service.createSession(otherId, null, null)!;
	const key = keys.createApiKey(targetId, {}).plainText;
	await me(target.token);
	const result = await ban(true);
	expect(result.statusCode, result.body).toBe(200);
	expect(result.json().banned).toBe(true);
	expect((await me(target.token)).statusCode).toBe(401);
	expect(service.getSessionByToken(incoming.token)).toBeUndefined();
	expect(service.getSessionByToken(outgoing.token)).toBeUndefined();
	expect((await me(other.token)).statusCode).toBe(200);
	expect(await keys.getApiKeyRecord(key)).toBeNull();
	expect((await app.inject({ url: '/api/v1/users/me', headers: { 'x-api-key': key } })).statusCode).toBe(401);
	expect(
		(
			await app.inject({
				method: 'POST',
				url: '/api/v1/auth/login',
				payload: { username: 'target', password: 'ban-test-password' },
			})
		).statusCode,
	).toBe(401);
	expect((await ban(true)).statusCode).toBe(200);
	expect((await ban(false)).json().banned).toBe(false);
	expect(await keys.getApiKeyRecord(key)).toBeTruthy();
	expect((await me(target.token)).statusCode).toBe(401);
	expect(
		(
			await app.inject({
				method: 'POST',
				url: '/api/v1/auth/login',
				payload: { username: 'target', password: 'ban-test-password' },
			})
		).statusCode,
	).toBe(200);
	const { auditLogs } = await import('@/db/schema/auditLogs.ts');
	const audit = db.select().from(auditLogs).where(eq(auditLogs.actor_user_id, adminId)).all();
	expect(audit.map((row) => row.action)).toEqual(['user.banned', 'user.unbanned']);
});

test('rejects anonymous, ordinary, impersonated, and scoped-key actors and self bans', async () => {
	expect((await ban(true, 'target', 'invalid')).statusCode).toBe(401);
	expect((await ban(true, 'target', service.createSession(otherId, null, null)!.token)).statusCode).toBe(403);
	expect((await ban(true, 'admin')).statusCode).toBe(400);
	expect((await ban(true, 'missing')).statusCode).toBe(404);
	db.insert(rolesToUsers).values({ user_id: otherId, role_id: adminRoleId }).run();
	const impersonation = service.createImpersonationSession(
		otherId,
		adminId,
		service.createSession(otherId, null, null).id,
		null,
		null,
	)!;
	expect((await ban(true, 'target', impersonation.token)).statusCode).toBe(403);
	const key = keys.createApiKey(adminId, { permissions: JSON.stringify({ app: ['canUploadFiles'] }) }).plainText;
	expect(
		(
			await app.inject({
				method: 'PATCH',
				url: '/api/v1/users/target',
				headers: { 'x-api-key': key },
				payload: { banned: true },
			})
		).statusCode,
	).toBe(403);
	expect(
		(await app.inject({ method: 'PATCH', url: '/api/v1/users/target', cookies: cookies(token), payload: {} }))
			.statusCode,
	).toBe(400);
	expect(db.select().from(users).where(eq(users.id, targetId)).get()?.banned).toBe(false);
});

test('refuses to ban or unban a user holding permissions the actor lacks, leaving sessions intact', async () => {
	const limited = db
		.insert(roles)
		.values({ uuid: 'user-manager', name: 'user-manager', can_manage_users: true })
		.returning()
		.get()!;
	db.delete(rolesToUsers).where(eq(rolesToUsers.user_id, adminId)).run();
	db.insert(rolesToUsers)
		.values([
			{ user_id: adminId, role_id: limited.id },
			{ user_id: targetId, role_id: adminRoleId },
		])
		.run();
	const target = service.createSession(targetId, null, null)!;
	const result = await ban(true);
	expect(result.statusCode, result.body).toBe(403);
	expect(result.json().message).toContain('permissions you do not have');
	expect(db.select().from(users).where(eq(users.id, targetId)).get()?.banned).toBe(false);
	expect(service.getSessionByToken(target.token)?.user_id).toBe(targetId);
	expect((await ban(true, 'other')).statusCode).toBe(200);
	db.update(users).set({ banned: true }).where(eq(users.id, targetId)).run();
	expect((await ban(false)).statusCode).toBe(403);
	expect(db.select().from(users).where(eq(users.id, targetId)).get()?.banned).toBe(true);
	db.insert(rolesToUsers).values({ user_id: adminId, role_id: adminRoleId }).run();
	expect((await ban(false)).statusCode).toBe(200);
	expect((await ban(true)).statusCode).toBe(200);
});

test('immediately closes existing session and API-key event streams, including outgoing impersonation', async () => {
	db.insert(rolesToUsers).values({ user_id: targetId, role_id: adminRoleId }).run();
	const session = service.createSession(targetId, null, null)!;
	const outgoing = service.createImpersonationSession(
		targetId,
		otherId,
		service.createSession(targetId, null, null).id,
		null,
		null,
	)!;
	const key = keys.createApiKey(targetId, {}).plainText;
	const controller = new AbortController();
	try {
		const readers = [];
		for (const headers of [
			{ cookie: `${SESSION_COOKIE_NAME}=${session.token}` },
			{ 'x-api-key': key },
			{ cookie: `${SESSION_COOKIE_NAME}=${outgoing.token}` },
		]) {
			const response = await fetch(`${baseUrl}/api/v1/sse`, {
				headers: { ...headers, accept: 'text/event-stream' },
				signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]),
			});
			expect(response.status).toBe(200);
			const reader = response.body!.getReader();
			await reader.read();
			readers.push(reader);
		}
		expect((await ban(true)).statusCode).toBe(200);
		for (const reader of readers) expect((await reader.read()).done).toBe(true);
	} finally {
		controller.abort();
	}
});
