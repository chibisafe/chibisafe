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
import { ADMIN_SESSION_COOKIE_NAME, SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-impersonation-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let users: (typeof import('@/db/schema/users.ts'))['users'];
let sessions: (typeof import('@/db/schema/users.ts'))['sessions'];
let sessionService: typeof import('@/services/session.ts');
let adminId: number;
let memberId: number;
let secondAdminId: number;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ users, sessions } = await import('@/db/schema/users.ts'));
	sessionService = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const adminRole = await ensureAdminAppRole();
	function addUser(uuid: string) {
		return db.insert(users).values({ uuid, username: uuid, password: 'hash' }).returning().get()!.id;
	}
	adminId = addUser('admin');
	memberId = addUser('member');
	secondAdminId = addUser('second-admin');
	assignAppRoleToUser(adminId, adminRole.id);
	assignAppRoleToUser(secondAdminId, adminRole.id);
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/impersonation.ts')).default);
	await app.register((await import('@/routes/v1/users/me.ts')).default);
	await app.register(async (scope) => {
		await scope.register((await import('@/middlewares/auth.ts')).authMiddleware);
		scope.post('/write', async (request) => ({ userId: request.userId }));
	});
	await app.ready();
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});

function original(userId = adminId) {
	return sessionService.createSession(userId, null, null)!;
}
function cookieFor(token: string) {
	return { [SESSION_COOKIE_NAME]: token };
}
async function enter(token: string, userUuid = 'member') {
	return app.inject({
		method: 'POST',
		url: '/api/v1/auth/impersonate',
		cookies: cookieFor(token),
		payload: { userUuid },
	});
}
function responseCookies(response: Awaited<ReturnType<typeof enter>>) {
	return Object.fromEntries(
		response.cookies.filter((cookie) => cookie.value).map((cookie) => [cookie.name, cookie.value]),
	);
}
const stop = (cookies: Record<string, string>) =>
	app.inject({ method: 'POST', url: '/api/v1/auth/stop-impersonation', cookies });

test('switches permissions, reports impersonation without leaking the backup token, and restores the original session', async () => {
	const admin = original();
	const entered = await enter(admin.token);
	expect(entered.statusCode, entered.body).toBe(200);
	expect(entered.json().user.permissions.canManageUsers).toBe(false);
	const cookies = responseCookies(entered);
	expect(cookies[ADMIN_SESSION_COOKIE_NAME]).toBe(admin.token);
	const me = await app.inject({ url: '/api/v1/users/me', cookies });
	expect(me.statusCode, me.body).toBe(200);
	expect(me.json()).toMatchObject({ uuid: 'member', impersonating: true, permissions: { canManageUsers: false } });
	expect(me.body).not.toContain(admin.token);
	const normal = await app.inject({ url: '/api/v1/users/me', cookies: cookieFor(original(memberId).token) });
	expect(normal.json().impersonating).toBe(false);
	const returned = await stop(cookies);
	expect(returned.statusCode, returned.body).toBe(204);
	expect(responseCookies(returned)[SESSION_COOKIE_NAME]).toBe(admin.token);
	expect(sessionService.getSessionByToken(cookies[SESSION_COOKIE_NAME]!)).toBeUndefined();
	expect(sessionService.getSessionByToken(admin.token)?.user_id).toBe(adminId);
	const { auditLogs } = await import('@/db/schema/auditLogs.ts');
	expect(db.select().from(auditLogs).all()).toEqual(
		expect.arrayContaining([
			expect.objectContaining({ action: 'impersonation.started', actor_user_id: adminId, target_uuid: 'member' }),
			expect.objectContaining({ action: 'impersonation.stopped', actor_user_id: adminId }),
		]),
	);
});

test('rejects anonymous, unprivileged, API-key, self, banned, and nested switches', async () => {
	expect((await enter('invalid')).statusCode).toBe(401);
	expect((await enter(original(memberId).token)).statusCode).toBe(401);
	expect((await enter(original().token, 'admin')).statusCode).toBe(400);
	db.update(users).set({ banned: true }).where(eq(users.id, memberId)).run();
	expect((await enter(original().token)).statusCode).toBe(400);
	db.update(users).set({ banned: false }).where(eq(users.id, memberId)).run();
	const { createApiKey } = await import('@/services/apiKey.ts');
	const key = createApiKey(adminId, {}).plainText;
	expect(
		(
			await app.inject({
				method: 'POST',
				url: '/api/v1/auth/impersonate',
				headers: { 'x-api-key': key },
				payload: { userUuid: 'member' },
			})
		).statusCode,
	).toBe(401);
	const nested = responseCookies(await enter(original().token, 'second-admin'));
	const rejected = await app.inject({
		method: 'POST',
		url: '/api/v1/auth/impersonate',
		cookies: nested,
		payload: { userUuid: 'member' },
	});
	expect(rejected.statusCode).toBe(400);
	expect((await stop(nested)).statusCode).toBe(204);
});

test('preserves the rotated original token and can return after target rotation', async () => {
	const admin = original();
	db.update(sessions)
		.set({ last_rotated_at: new Date(Date.now() - 4 * 86400000) })
		.where(eq(sessions.id, admin.id))
		.run();
	const cookies = responseCookies(await enter(admin.token));
	expect(cookies[ADMIN_SESSION_COOKIE_NAME]).not.toBe(admin.token);
	expect(sessionService.getSessionByToken(cookies[ADMIN_SESSION_COOKIE_NAME]!)?.user_id).toBe(adminId);
	const target = sessionService.getSessionByToken(cookies[SESSION_COOKIE_NAME]!)!;
	db.update(sessions)
		.set({ last_rotated_at: new Date(Date.now() - 4 * 86400000) })
		.where(eq(sessions.id, target.id))
		.run();
	expect((await stop(cookies)).statusCode).toBe(204);
	expect(db.select().from(sessions).where(eq(sessions.id, target.id)).get()).toBeUndefined();
});

test.each(['banned', 'expired', 'revoked'] as const)('returns even when the target session is %s', async (reason) => {
	const cookies = responseCookies(await enter(original().token));
	const target = sessionService.getSessionByToken(cookies[SESSION_COOKIE_NAME]!)!;
	if (reason === 'banned') db.update(users).set({ banned: true }).where(eq(users.id, memberId)).run();
	if (reason === 'expired')
		db.update(sessions)
			.set({ expires_at: new Date(0) })
			.where(eq(sessions.id, target.id))
			.run();
	if (reason === 'revoked') sessionService.deleteSession(target.id);
	const state = await app.inject({ url: '/api/v1/auth/impersonation', cookies });
	expect(state.json()).toEqual({ canReturn: true });
	expect(state.headers['cache-control']).toBe('no-store');
	expect((await stop(cookies)).statusCode).toBe(204);
	db.update(users).set({ banned: false }).where(eq(users.id, memberId)).run();
});

test('an expired original session clears both cookies and requires a fresh sign-in', async () => {
	const admin = original();
	const cookies = responseCookies(await enter(admin.token));
	db.update(sessions)
		.set({ expires_at: new Date(0) })
		.where(eq(sessions.id, admin.id))
		.run();
	const response = await stop(cookies);
	expect(response.statusCode).toBe(401);
	expect(response.cookies.filter((cookie) => !cookie.value).map((cookie) => cookie.name)).toEqual(
		expect.arrayContaining([SESSION_COOKIE_NAME, ADMIN_SESSION_COOKIE_NAME]),
	);
	expect(sessionService.getSessionByToken(cookies[SESSION_COOKIE_NAME]!)).toBeUndefined();
});

test('rejects stale-tab mutations before their handler and keeps ordinary sessions intact on invalid return', async () => {
	const admin = original();
	const cookies = responseCookies(await enter(admin.token));
	const stale = await app.inject({ method: 'POST', url: '/write', cookies, headers: { 'x-files-user': 'admin' } });
	expect(stale.statusCode).toBe(409);
	expect(stale.headers['x-files-account-changed']).toBe('true');
	const signedOut = await app.inject({ method: 'POST', url: '/write', headers: { 'x-files-user': 'admin' } });
	expect(signedOut.statusCode).toBe(409);
	const valid = await app.inject({ method: 'POST', url: '/write', cookies, headers: { 'x-files-user': 'member' } });
	expect(valid.json()).toEqual({ userId: memberId });
	expect(
		(await stop({ ...cookieFor(admin.token), [ADMIN_SESSION_COOKIE_NAME]: original(secondAdminId).token })).statusCode,
	).toBe(400);
	expect(sessionService.getSessionByToken(admin.token)?.user_id).toBe(adminId);
});

test('return does not require the original account to retain management permission', async () => {
	const { rolesToUsers } = await import('@/db/schema/roles.ts');
	const cookies = responseCookies(await enter(original(secondAdminId).token));
	db.delete(rolesToUsers).where(eq(rolesToUsers.user_id, secondAdminId)).run();
	expect((await stop(cookies)).statusCode).toBe(204);
});
