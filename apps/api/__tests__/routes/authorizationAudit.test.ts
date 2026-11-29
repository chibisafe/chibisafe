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

const directory = mkdtempSync(join(tmpdir(), 'files-authorization-audit-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let users: (typeof import('@/db/schema/users.ts'))['users'];
let roles: (typeof import('@/db/schema/roles.ts'))['roles'];
let sessionService: typeof import('@/services/session.ts');
let adminRole: { id: number; uuid: string };
let sequence = 0;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ users } = await import('@/db/schema/users.ts'));
	({ roles } = await import('@/db/schema/roles.ts'));
	sessionService = await import('@/services/session.ts');
	const { ensureAdminAppRole } = await import('@/services/role.ts');
	const ensured = await ensureAdminAppRole();
	adminRole = db.select().from(roles).where(eq(roles.id, ensured.id)).get()!;
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	for (const route of await Promise.all([
		import('@/routes/v1/auth.ts'),
		import('@/routes/v1/impersonation.ts'),
		import('@/routes/v1/users/me.ts'),
		import('@/routes/v1/users.ts'),
		import('@/routes/v1/users/apiKeys.ts'),
		import('@/routes/v1/users/roles.ts'),
		import('@/routes/v1/users/ban.ts'),
		import('@/routes/v1/roles.ts'),
		import('@/routes/v1/roles/root.ts'),
		import('@/routes/v1/sessions.ts'),
		import('@/routes/v1/folders/share.ts'),
		import('@/routes/v1/folders/public.ts'),
		import('@/routes/v1/passkeys.ts'),
	]))
		await app.register(route.default);
	await app.ready();
});

afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});

async function actor(kind: 'admin' | 'manager' | 'role-manager' | 'member') {
	const uuid = `${kind}-${++sequence}`;
	const user = db.insert(users).values({ uuid, username: uuid, password: 'unused' }).returning().get()!;
	const { assignAppRoleToUser } = await import('@/services/role.ts');
	if (kind === 'admin') assignAppRoleToUser(user.id, adminRole.id);
	if (kind === 'manager' || kind === 'role-manager') {
		const role = db
			.insert(roles)
			.values({ uuid, name: uuid, can_manage_users: kind === 'manager', can_manage_roles: kind === 'role-manager' })
			.returning()
			.get()!;
		assignAppRoleToUser(user.id, role.id);
	}
	const session = sessionService.createSession(user.id, null, null);
	return { ...user, session, cookies: { [SESSION_COOKIE_NAME]: session.token } };
}

async function impersonate(manager: Awaited<ReturnType<typeof actor>>, target: Awaited<ReturnType<typeof actor>>) {
	const response = await app.inject({
		method: 'POST',
		url: '/api/v1/auth/impersonate',
		cookies: manager.cookies,
		payload: { userUuid: target.uuid },
	});
	expect(response.statusCode, response.body).toBe(200);
	return Object.fromEntries(response.cookies.filter((entry) => entry.value).map((entry) => [entry.name, entry.value]));
}

test('AUD-01: user manager cannot impersonate an administrator or assign admin roles', async () => {
	const manager = await actor('manager');
	const admin = await actor('admin');
	expect(
		(
			await app.inject({
				method: 'PUT',
				url: `/api/v1/users/${manager.uuid}/roles`,
				cookies: manager.cookies,
				payload: { uuids: [adminRole.uuid] },
			})
		).statusCode,
	).toBe(401);
	expect(
		(
			await app.inject({
				method: 'POST',
				url: '/api/v1/auth/impersonate',
				cookies: manager.cookies,
				payload: { userUuid: admin.uuid },
			})
		).statusCode,
	).toBe(403);
	const me = await app.inject({ url: '/api/v1/users/me', cookies: manager.cookies });
	expect(me.json().permissions.canManageSettings).toBe(false);
});

test('AUD-02: impersonation rejects every API-key management operation', async () => {
	const manager = await actor('manager');
	const member = await actor('member');
	const { createApiKey, getApiKeyRecord } = await import('@/services/apiKey.ts');
	const key = createApiKey(member.id, {});
	const cookies = await impersonate(manager, member);
	for (const method of ['GET', 'POST', 'PATCH', 'DELETE'] as const) {
		const url = '/api/v1/users/me/api-keys' + (method === 'PATCH' || method === 'DELETE' ? `/${key.uuid}` : '');
		const payload = method === 'POST' || method === 'PATCH' ? { name: 'forbidden' } : undefined;
		expect((await app.inject({ method, url, cookies, payload })).statusCode).toBe(401);
	}
	expect(await getApiKeyRecord(key.plainText)).not.toBeNull();
});

test.each(['demote', 'promote-target', 'revoke', 'expire'] as const)(
	'AUD-03: impersonation loses access after %s',
	async (change) => {
		const manager = await actor('manager');
		const member = await actor('member');
		const admin = await actor('admin');
		const cookies = await impersonate(manager, member);
		const child = sessionService.getSessionByToken(cookies[SESSION_COOKIE_NAME]!)!;
		expect(sessionService.isSessionActive(child.id)).toBe(true);
		if (change === 'demote' || change === 'promote-target') {
			const target = change === 'demote' ? manager : member;
			expect(
				(
					await app.inject({
						method: 'PUT',
						url: `/api/v1/users/${target.uuid}/roles`,
						cookies: admin.cookies,
						payload: { uuids: change === 'demote' ? [] : [adminRole.uuid] },
					})
				).statusCode,
			).toBe(204);
		} else if (change === 'revoke') {
			expect(
				(
					await app.inject({
						method: 'DELETE',
						url: `/api/v1/auth/sessions/${manager.session.id}`,
						cookies: manager.cookies,
					})
				).statusCode,
			).toBe(204);
		} else {
			const { sessions } = await import('@/db/schema/users.ts');
			db.update(sessions)
				.set({ expires_at: new Date(0) })
				.where(eq(sessions.id, manager.session.id))
				.run();
		}
		expect((await app.inject({ url: '/api/v1/users/me', cookies })).statusCode).toBe(401);
		expect(sessionService.isSessionActive(child.id)).toBe(false);
	},
);

test('AUD-04: impersonator cannot list or revoke target login sessions', async () => {
	const manager = await actor('manager');
	const member = await actor('member');
	const cookies = await impersonate(manager, member);
	expect((await app.inject({ url: '/api/v1/auth/sessions', cookies })).statusCode).toBe(401);
	expect(
		(await app.inject({ method: 'DELETE', url: `/api/v1/auth/sessions/${member.session.id}`, cookies })).statusCode,
	).toBe(401);
	expect((await app.inject({ url: '/api/v1/users/me', cookies: member.cookies })).statusCode).toBe(200);
});

test('AUD-05: logout revokes both related sessions with only the active cookie, preserving unrelated logins', async () => {
	const manager = await actor('manager');
	const member = await actor('member');
	const remote = sessionService.createSession(manager.id, null, null);
	const cookies = await impersonate(manager, member);
	const activeCookie = { [SESSION_COOKIE_NAME]: cookies[SESSION_COOKIE_NAME]! };
	expect((await app.inject({ method: 'POST', url: '/api/v1/auth/logout', cookies: activeCookie })).statusCode).toBe(
		204,
	);
	expect((await app.inject({ url: '/api/v1/users/me', cookies: activeCookie })).statusCode).toBe(401);
	expect((await app.inject({ url: '/api/v1/users/me', cookies: manager.cookies })).statusCode).toBe(401);
	expect(sessionService.getSessionByToken(remote.token)).toBeDefined();
});

test('AUD-06: owner without link-creation permission cannot reactivate an expired public share', async () => {
	const member = await actor('member');
	const { folders, folderShare } = await import('@/db/schema/folders.ts');
	const folder = db
		.insert(folders)
		.values({ uuid: 'audit-folder', name: 'audit-folder', user_id: member.id })
		.returning()
		.get()!;
	db.insert(folderShare)
		.values({ uuid: 'audit-share', identifier: 'audit-public', folder_id: folder.id, expires_at: new Date(0) })
		.run();
	const url = '/api/v1/folders/audit-folder/share';
	expect((await app.inject({ method: 'POST', url, cookies: member.cookies, payload: {} })).statusCode).toBe(401);
	const patched = await app.inject({
		method: 'PATCH',
		url: `${url}/audit-share`,
		cookies: member.cookies,
		payload: { expiresAt: null, allowZipDownload: true },
	});
	expect(patched.statusCode, patched.body).toBe(401);
	expect((await app.inject({ url: '/api/v1/folders/public/audit-public' })).statusCode).toBe(404);
});

test('role managers cannot grant themselves permissions through edits, creation, or assignment', async () => {
	const manager = await actor('role-manager');
	const forbidden = await app.inject({
		method: 'PATCH',
		url: `/api/v1/roles/${manager.uuid}`,
		cookies: manager.cookies,
		payload: { permissions: { canManageSettings: true } },
	});
	expect(forbidden.statusCode, forbidden.body).toBe(403);
	expect(
		(
			await app.inject({
				method: 'POST',
				url: '/api/v1/roles',
				cookies: manager.cookies,
				payload: { name: 'forbidden-role', permissions: { canManageUsers: true } },
			})
		).statusCode,
	).toBe(403);
	expect(
		(
			await app.inject({
				method: 'PUT',
				url: `/api/v1/users/${manager.uuid}/roles`,
				cookies: manager.cookies,
				payload: { uuids: [adminRole.uuid] },
			})
		).statusCode,
	).toBe(403);
	const after = await app.inject({ url: '/api/v1/users/me', cookies: manager.cookies });
	expect(after.json().permissions.canManageSettings).toBe(false);
	const allowed = await app.inject({
		method: 'PATCH',
		url: `/api/v1/roles/${manager.uuid}`,
		cookies: manager.cookies,
		payload: { permissions: { canUploadFiles: true } },
	});
	expect(allowed.statusCode).toBe(200);
});

test('negative controls: impersonation cannot register passkeys and API keys cannot mint API keys', async () => {
	const manager = await actor('manager');
	const member = await actor('member');
	const cookies = await impersonate(manager, member);
	expect((await app.inject({ method: 'POST', url: '/api/v1/auth/passkey/register-options', cookies })).statusCode).toBe(
		403,
	);
	const { createApiKey } = await import('@/services/apiKey.ts');
	const key = createApiKey(member.id, {});
	expect(
		(
			await app.inject({
				method: 'POST',
				url: '/api/v1/users/me/api-keys',
				headers: { 'x-api-key': key.plainText },
				payload: {},
			})
		).statusCode,
	).toBe(401);
});

test('password attempts are limited per account even when the source IP changes', async () => {
	const { resetAuthThrottleForTests } = await import('@/util/authThrottle.ts');
	resetAuthThrottleForTests();
	try {
		for (let attempt = 0; attempt < 5; attempt++) {
			const response = await app.inject({
				method: 'POST',
				url: '/api/v1/auth/login',
				remoteAddress: `192.0.2.${attempt + 1}`,
				payload: { username: 'missing-account', password: 'wrong-password' },
			});
			expect(response.statusCode).toBe(401);
		}
		expect(
			(
				await app.inject({
					method: 'POST',
					url: '/api/v1/auth/login',
					remoteAddress: '192.0.2.99',
					payload: { username: 'MISSING-ACCOUNT', password: 'wrong-password' },
				})
			).statusCode,
		).toBe(429);
		expect(
			(
				await app.inject({
					method: 'POST',
					url: '/api/v1/auth/login',
					remoteAddress: '192.0.2.100',
					payload: { username: 'another-account', password: 'wrong-password' },
				})
			).statusCode,
		).toBe(401);
	} finally {
		resetAuthThrottleForTests();
	}
});

test('a scoped admin key cannot grant excluded permissions through user creation or assignment', async () => {
	const admin = await actor('admin');
	const member = await actor('member');
	const { createApiKey } = await import('@/services/apiKey.ts');
	const key = createApiKey(admin.id, { permissions: JSON.stringify({ app: ['canManageUsers', 'canManageRoles'] }) });
	const headers = { 'x-api-key': key.plainText };
	const response = await app.inject({
		method: 'POST',
		url: '/api/v1/users',
		headers,
		payload: { username: 'forbidden_admin', password: 'unused-long-password', roleUuids: [adminRole.uuid] },
	});
	expect(response.statusCode, response.body).toBe(403);
	expect(db.select().from(users).where(eq(users.username, 'forbidden_admin')).get()).toBeUndefined();
	expect(
		(
			await app.inject({
				method: 'PUT',
				url: `/api/v1/users/${member.uuid}/roles`,
				headers,
				payload: { uuids: [adminRole.uuid] },
			})
		).statusCode,
	).toBe(403);
});

test('default-role user creation cannot grant permissions absent from the manager', async () => {
	const manager = await actor('manager');
	const { ensureDefaultAppRole } = await import('@/services/role.ts');
	const role = await ensureDefaultAppRole();
	db.update(roles).set({ can_manage_settings: true }).where(eq(roles.id, role.id)).run();
	try {
		const response = await app.inject({
			method: 'POST',
			url: '/api/v1/users',
			cookies: manager.cookies,
			payload: { username: 'default_ceiling', password: 'long-enough-password' },
		});
		expect(response.statusCode, response.body).toBe(403);
		expect(db.select().from(users).where(eq(users.username, 'default_ceiling')).get()).toBeUndefined();
	} finally {
		db.update(roles).set({ can_manage_settings: false }).where(eq(roles.id, role.id)).run();
	}
});

test.each(['demote', 'revoke-session', 'promote-role', 'narrow-key'] as const)(
	'user creation rechecks authorization after password hashing: %s',
	async (change) => {
		const admin = await actor('admin');
		const assigned = db
			.insert(roles)
			.values({ uuid: `race-role-${change}`, name: `race-role-${change}` })
			.returning()
			.get()!;
		const passwords = await import('@/services/password.ts');
		const original = passwords.hashPassword;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const spy = vi.spyOn(passwords, 'hashPassword').mockImplementationOnce(async (password) => {
			entered.resolve();
			await release.promise;
			return original(password);
		});
		const { createApiKey } = await import('@/services/apiKey.ts');
		const key = createApiKey(admin.id, {});
		const username = `race_${change.replaceAll('-', '_')}`;
		const response = app
			.inject({
				method: 'POST',
				url: '/api/v1/users',
				...(change === 'narrow-key' ? { headers: { 'x-api-key': key.plainText } } : { cookies: admin.cookies }),
				payload: { username, password: 'long-enough-password', roleUuids: [assigned.uuid] },
			})
			.then((result) => result);
		try {
			await entered.promise;
			if (change === 'revoke-session') sessionService.deleteSession(admin.session.id);
			if (change === 'demote' || change === 'promote-role') {
				const { rolesToUsers } = await import('@/db/schema/roles.ts');
				db.delete(rolesToUsers).where(eq(rolesToUsers.user_id, admin.id)).run();
				const limited = db
					.insert(roles)
					.values({
						uuid: `limited-${change}`,
						name: `limited-${change}`,
						can_manage_users: change === 'promote-role',
						can_manage_roles: change === 'promote-role',
					})
					.returning()
					.get()!;
				db.insert(rolesToUsers).values({ user_id: admin.id, role_id: limited.id }).run();
				if (change === 'promote-role')
					db.update(roles).set({ can_manage_settings: true }).where(eq(roles.id, assigned.id)).run();
			}
			if (change === 'narrow-key') {
				const { updateApiKey } = await import('@/services/apiKey.ts');
				updateApiKey(key.uuid, admin.id, { permissions: JSON.stringify({ app: [] }) });
			}
			release.resolve();
			const result = await response;
			expect([401, 403], result.body).toContain(result.statusCode);
			expect(db.select().from(users).where(eq(users.username, username)).get()).toBeUndefined();
		} finally {
			release.resolve();
			await response;
			spy.mockRestore();
		}
	},
);

test.each(['password-reset', 'ban'] as const)(
	'login rejects a credential invalidated during verification: %s',
	async (change) => {
		const member = await actor('member');
		const passwords = await import('@/services/password.ts');
		const password = 'original-login-password';
		db.update(users)
			.set({ password: await passwords.hashPassword(password) })
			.where(eq(users.id, member.id))
			.run();
		const original = passwords.verifyPassword;
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const spy = vi.spyOn(passwords, 'verifyPassword').mockImplementationOnce(async (...args) => {
			entered.resolve();
			await release.promise;
			return original(...args);
		});
		const response = app
			.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: member.username, password } })
			.then((result) => result);
		try {
			await entered.promise;
			db.update(users)
				.set(
					change === 'ban'
						? { banned: true }
						: { password: await passwords.hashPassword('replacement-login-password') },
				)
				.where(eq(users.id, member.id))
				.run();
			release.resolve();
			const result = await response;
			expect(result.statusCode, result.body).toBe(401);
			expect(result.cookies.some((entry) => entry.name === SESSION_COOKIE_NAME && entry.value)).toBe(false);
		} finally {
			release.resolve();
			await response;
			spy.mockRestore();
		}
	},
);

test('valid credentials still sign in from a fresh IP during account-wide throttling', async () => {
	const member = await actor('member');
	const password = 'valid-test-password';
	const { hashPassword } = await import('@/services/password.ts');
	const { recordAuthFailure } = await import('@/util/authThrottle.ts');
	db.update(users)
		.set({ password: await hashPassword(password) })
		.where(eq(users.id, member.id))
		.run();
	for (let attempt = 0; attempt < 5; attempt++) recordAuthFailure(`password-account:${member.username}`);
	const result = await app.inject({
		method: 'POST',
		url: '/api/v1/auth/login',
		remoteAddress: '192.0.2.211',
		payload: { username: member.username, password },
	});
	expect(result.statusCode).toBe(200);
	expect(result.cookies.some((cookie) => cookie.name === SESSION_COOKIE_NAME)).toBe(true);
});

test('passkey verification commits only against the still-enrolled credential and its observed counter', async () => {
	const member = await actor('member');
	const { passkeys } = await import('@/db/schema/passkeys.ts');
	const { createPasskey, updatePasskeyCounter, deletePasskey } = await import('@/services/passkey.ts');
	const key = createPasskey(member.id, {
		credentialId: 'counter-check',
		publicKey: 'fixture',
		counter: 0,
		backedUp: false,
		deviceType: 'singleDevice',
	})!;
	const stored = db.select().from(passkeys).where(eq(passkeys.uuid, key.uuid)).get()!;
	expect(updatePasskeyCounter(stored.id, 0, 0)).toBe(true);
	expect(updatePasskeyCounter(stored.id, 0, 1)).toBe(true);
	expect(updatePasskeyCounter(stored.id, 0, 2)).toBe(false);
	deletePasskey(key.uuid, member.id);
	expect(updatePasskeyCounter(stored.id, 1, 2)).toBe(false);
});
