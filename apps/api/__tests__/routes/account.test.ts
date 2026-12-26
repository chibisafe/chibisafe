import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import { eq } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { TOTP } from 'otpauth';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { resetAuthThrottleForTests } from '@/util/authThrottle.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-account-'));
const oldPassword = 'original-test-password';
const newPassword = 'replacement-test-password';
let app: FastifyInstance;
let baseUrl: string;
let db: (typeof import('@/db/db.ts'))['db'];
let users: (typeof import('@/db/schema/users.ts'))['users'];
let sessions: (typeof import('@/db/schema/users.ts'))['sessions'];
let service: typeof import('@/services/session.ts');
let passwordHash: string;
let user: typeof users.$inferSelect;
let session: ReturnType<typeof service.createSession>;
let counter = 0;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ users, sessions } = await import('@/db/schema/users.ts'));
	service = await import('@/services/session.ts');
	passwordHash = await (await import('@/services/password.ts')).hashPassword(oldPassword);
	app = fastify();
	app.setErrorHandler((error, _request, reply) => {
		const status =
			error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
		return reply.status(status).send({ message: error instanceof Error ? error.message : 'Request failed' });
	});
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register((await import('@fastify/sse')).default as never);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/users/account.ts')).default);
	await app.register((await import('@/routes/v1/users/me.ts')).default);
	await app.register((await import('@/routes/v1/auth.ts')).default);
	await app.register((await import('@/routes/v1/twoFactor.ts')).default);
	await app.register((await import('@/routes/v1/sse.ts')).default);
	baseUrl = await app.listen({ host: '127.0.0.1', port: 0 });
});
beforeEach(() => {
	resetAuthThrottleForTests();
	const name = `account_${++counter}`;
	user = db.insert(users).values({ uuid: name, username: name, password: passwordHash }).returning().get()!;
	session = service.createSession(user.id, null, null)!;
});
afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});
const patch = (body: object, token = session!.token) =>
	app.inject({
		method: 'PATCH',
		url: '/api/v1/users/me',
		cookies: { [SESSION_COOKIE_NAME]: token },
		payload: body,
	});
const login = (username: string, password: string, code?: string) =>
	app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password, code } });

test('requires a verified authenticator or single-use recovery code for password sign-in', async () => {
	const url = '/api/v1/auth/two-factor';
	const cookies = { [SESSION_COOKIE_NAME]: session!.token };
	const otherSession = service.createSession(user.id, null, null)!;
	const setup = await app.inject({ method: 'POST', url: `${url}/setup`, cookies });
	expect(setup.statusCode, setup.body).toBe(200);
	expect(setup.headers['cache-control']).toContain('no-store');
	expect(setup.json().qrCode).toMatch(/^data:image\/png;base64,/);
	const totp = new TOTP({ secret: setup.json().secret });
	const timestamp = Date.now();
	const confirmBody = { password: oldPassword, code: totp.generate({ timestamp }) };
	const confirm = (token: string, payload = confirmBody) =>
		app.inject({
			method: 'POST',
			url: `${url}/confirm`,
			cookies: { [SESSION_COOKIE_NAME]: token },
			payload,
		});

	expect((await login(user.username, oldPassword)).statusCode).toBe(200);
	expect((await confirm(otherSession.token)).statusCode).toBe(409);
	expect((await confirm(session!.token, { ...confirmBody, password: 'wrong' })).statusCode).toBe(400);
	const confirmed = await confirm(session!.token);
	expect(confirmed.statusCode, confirmed.body).toBe(200);
	const { recoveryCodes } = confirmed.json<{ recoveryCodes: string[] }>();
	expect(new Set(recoveryCodes).size).toBe(10);
	const token = confirmed.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)!.value;
	expect(service.getSessionByToken(otherSession.token)).toBeUndefined();
	expect(service.getSessionByToken(session!.token)).toBeUndefined();
	expect((await app.inject({ url, cookies: { [SESSION_COOKIE_NAME]: token } })).json()).toEqual({ enabled: true });

	const challenge = await login(user.username, oldPassword);
	expect(challenge.statusCode).toBe(401);
	expect(challenge.json().code).toBe('TWO_FACTOR_REQUIRED');
	expect(challenge.cookies).toEqual([]);
	expect((await login(user.username, oldPassword, confirmBody.code)).json().code).toBe('TWO_FACTOR_INVALID');
	const { twoFactor } = await import('@/db/schema/twoFactor.ts');
	const stored = db.select().from(twoFactor).where(eq(twoFactor.user_id, user.id)).get();
	expect(JSON.stringify(stored)).not.toContain(totp.secret.base32);
	expect(JSON.stringify(stored)).not.toContain(recoveryCodes[0]);

	const now = vi.spyOn(Date, 'now').mockReturnValue(timestamp + 30_000);
	try {
		const code = totp.generate();
		expect((await login(user.username, oldPassword, code)).statusCode).toBe(200);
		expect((await login(user.username, oldPassword, code)).json().code).toBe('TWO_FACTOR_INVALID');
	} finally {
		now.mockRestore();
	}
	const recoveryCode = recoveryCodes[0];
	const recovery = await Promise.all([
		login(user.username, oldPassword, recoveryCode),
		login(user.username, oldPassword, recoveryCode),
	]);
	expect(recovery.map(({ statusCode }) => statusCode).sort()).toEqual([200, 401]);
	const disabled = await app.inject({
		method: 'DELETE',
		url,
		cookies: { [SESSION_COOKIE_NAME]: token },
		payload: { password: oldPassword, code: recoveryCodes[1] },
	});
	expect(disabled.statusCode, disabled.body).toBe(204);
	expect((await login(user.username, oldPassword)).statusCode).toBe(200);
});

test('enabling two-factor revokes impersonation sessions started from the current session', async () => {
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	assignAppRoleToUser(user.id, (await ensureAdminAppRole()).id);
	const target = db
		.insert(users)
		.values({ uuid: 'impersonated', username: 'impersonated', password: passwordHash })
		.returning()
		.get()!;
	const targetOwn = service.createSession(target.id, null, null)!;
	const impersonation = service.createImpersonationSession(user.id, target.id, session!.id, null, null)!;
	expect(service.getSessionByToken(impersonation.token)?.user_id).toBe(target.id);

	const url = '/api/v1/auth/two-factor';
	const cookies = { [SESSION_COOKIE_NAME]: session!.token };
	const setup = await app.inject({ method: 'POST', url: `${url}/setup`, cookies });
	expect(setup.statusCode, setup.body).toBe(200);
	const confirmed = await app.inject({
		method: 'POST',
		url: `${url}/confirm`,
		cookies,
		payload: { password: oldPassword, code: new TOTP({ secret: setup.json().secret }).generate() },
	});
	expect(confirmed.statusCode, confirmed.body).toBe(200);
	const token = confirmed.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)!.value;
	expect(service.getSessionByToken(token)?.id).toBe(session!.id);
	expect(service.getSessionByToken(impersonation.token)).toBeUndefined();
	expect(db.select().from(sessions).where(eq(sessions.impersonated_by, user.id)).all()).toEqual([]);
	expect(service.getSessionByToken(targetOwn.token)?.user_id).toBe(target.id);
});

test('renames the account, refreshes cached identity, and uses the new username for sign-in', async () => {
	await app.inject({ url: '/api/v1/users/me', cookies: { [SESSION_COOKIE_NAME]: session!.token } });
	const result = await patch({ username: '  RENAMED_ACCOUNT  ' });
	expect(result.statusCode, result.body).toBe(200);
	expect(result.json()).toMatchObject({ uuid: user.uuid, username: 'renamed_account' });
	expect(result.headers['cache-control']).toBe('no-store');
	const me = await app.inject({ url: '/api/v1/users/me', cookies: { [SESSION_COOKIE_NAME]: session!.token } });
	expect(me.json().username).toBe('renamed_account');
	expect((await login(user.username, oldPassword)).statusCode).toBe(401);
	expect((await login('renamed_account', oldPassword)).statusCode).toBe(200);
	expect(db.select().from(users).where(eq(users.id, user.id)).get()?.password).toBe(passwordHash);
});

test('rejects duplicate and malformed usernames and empty updates without changing the account', async () => {
	db.insert(users).values({ uuid: 'taken', username: 'taken', password: passwordHash }).run();
	expect((await patch({ username: 'TAKEN' })).statusCode).toBe(409);
	for (const body of [
		{},
		{ username: 'a' },
		{ username: 'invalid space' },
		{ oldPassword },
		{ newPassword },
		{ newPassword: 'short', oldPassword },
		{ newPassword: 'é'.repeat(37), oldPassword },
	])
		expect((await patch(body)).statusCode).toBe(400);
	expect(db.select().from(users).where(eq(users.id, user.id)).get()?.username).toBe(user.username);
});

test('changes the password, rotates the current session, and revokes other and outgoing impersonation sessions', async () => {
	const remote = service.createSession(user.id, null, null)!;
	const other = db
		.insert(users)
		.values({ uuid: 'other', username: 'other', password: passwordHash })
		.returning()
		.get()!;
	const otherNormal = service.createSession(other.id, null, null)!;
	const impersonation = service.createImpersonationSession(
		user.id,
		other.id,
		service.createSession(user.id, null, null).id,
		null,
		null,
	)!;
	const { createApiKey, getApiKeyRecord } = await import('@/services/apiKey.ts');
	const key = createApiKey(user.id, {}).plainText;
	const result = await patch({ oldPassword, newPassword });
	expect(result.statusCode, result.body).toBe(200);
	const token = result.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)!.value;
	expect(token).not.toBe(session!.token);
	expect(service.getSessionByToken(token)?.id).toBe(session!.id);
	expect(service.getSessionByToken(session!.token)).toBeUndefined();
	expect(service.getSessionByToken(remote.token)).toBeUndefined();
	expect(service.getSessionByToken(impersonation.token)).toBeUndefined();
	expect(service.getSessionByToken(otherNormal.token)?.user_id).toBe(other.id);
	expect(await getApiKeyRecord(key)).toBeTruthy();
	expect((await login(user.username, oldPassword)).statusCode).toBe(401);
	expect((await login(user.username, newPassword)).statusCode).toBe(200);
	const { auditLogs } = await import('@/db/schema/auditLogs.ts');
	const logs = db.select().from(auditLogs).where(eq(auditLogs.actor_user_id, user.id)).all();
	expect(logs).toEqual(
		expect.arrayContaining([expect.objectContaining({ action: 'user.password_changed', metadata: null })]),
	);
	expect(JSON.stringify(logs)).not.toContain(newPassword);
	expect(JSON.stringify(logs)).not.toContain(oldPassword);
	expect(result.body).not.toContain(passwordHash);
});

test('incorrect current passwords do not change credentials and repeated attempts are throttled', async () => {
	for (let attempt = 0; attempt < 5; attempt++)
		expect((await patch({ oldPassword: 'wrong', newPassword })).statusCode).toBe(400);
	expect((await patch({ oldPassword, newPassword })).statusCode).toBe(429);
	expect(db.select().from(users).where(eq(users.id, user.id)).get()?.password).toBe(passwordHash);
	expect(service.getSessionByToken(session!.token)?.user_id).toBe(user.id);
});

test('requires a normal browser session and rejects API keys and impersonation', async () => {
	expect((await patch({ username: 'forbidden' }, 'invalid')).statusCode).toBe(401);
	const { createApiKey } = await import('@/services/apiKey.ts');
	const key = createApiKey(user.id, {}).plainText;
	const apiResult = await app.inject({
		method: 'PATCH',
		url: '/api/v1/users/me',
		headers: { 'x-api-key': key },
		payload: { username: 'forbidden' },
	});
	expect(apiResult.statusCode).toBe(401);
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	assignAppRoleToUser(user.id, (await ensureAdminAppRole()).id);
	const impersonation = service.createImpersonationSession(
		user.id,
		user.id,
		service.createSession(user.id, null, null).id,
		null,
		null,
	)!;
	expect((await patch({ username: 'forbidden' }, impersonation.token)).statusCode).toBe(403);
	expect((await patch({ oldPassword, newPassword }, impersonation.token)).statusCode).toBe(403);
	expect(db.select().from(users).where(eq(users.id, user.id)).get()?.username).toBe(user.username);
});

test('handles token renewal and concurrent password changes without accepting a stale password twice', async () => {
	db.update(sessions)
		.set({ last_rotated_at: new Date(Date.now() - 4 * 86400000) })
		.where(eq(sessions.id, session!.id))
		.run();
	const result = await patch({ username: 'after_rotation' });
	expect(result.statusCode, result.body).toBe(200);
	const token = result.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)!.value;
	const responses = await Promise.all([
		patch({ oldPassword, newPassword }, token),
		patch({ oldPassword, newPassword: 'another-replacement-password' }, token),
	]);
	expect(responses.filter((response) => response.statusCode === 200)).toHaveLength(1);
	expect(responses.filter((response) => response.statusCode === 401 || response.statusCode === 409)).toHaveLength(1);
});

test('revoked sessions stop receiving live file events after a password change', async () => {
	const remote = service.createSession(user.id, null, null)!;
	const controller = new AbortController();
	try {
		const response = await fetch(`${baseUrl}/api/v1/sse`, {
			headers: { cookie: `${SESSION_COOKIE_NAME}=${remote.token}`, accept: 'text/event-stream' },
			signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5_000)]),
		});
		expect(response.status).toBe(200);
		const reader = response.body!.getReader();
		await reader.read();
		expect((await patch({ oldPassword, newPassword })).statusCode).toBe(200);
		const { emitServerEvent } = await import('@/util/serverEvents.ts');
		emitServerEvent(user.id, 'file.postProcessing.completed', {
			uuid: 'private-file',
			identifier: 'secret',
			filename: 'private.png',
		});
		let remaining = '';
		while (true) {
			const next = await reader.read();
			if (next.done) break;
			remaining += new TextDecoder().decode(next.value);
		}
		expect(remaining).not.toContain('private-file');
		expect(remaining).not.toContain('private.png');
	} finally {
		controller.abort();
	}
});
