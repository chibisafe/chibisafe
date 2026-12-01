import { execFileSync } from 'node:child_process';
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
import { hashInviteToken } from '@/util/inviteToken.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-invites-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let invites: (typeof import('@/db/schema/userInvites.ts'))['userInvites'];
let users: (typeof import('@/db/schema/users.ts'))['users'];
let createInvite: (typeof import('@/services/invite.ts'))['createInvite'];
let adminCookie: string;
let memberCookie: string;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ userInvites: invites } = await import('@/db/schema/userInvites.ts'));
	({ users } = await import('@/db/schema/users.ts'));
	({ createInvite } = await import('@/services/invite.ts'));
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const { createSession } = await import('@/services/session.ts');
	const admin = db.insert(users).values({ uuid: 'admin', username: 'admin', password: 'hash' }).returning().get()!;
	const member = db.insert(users).values({ uuid: 'member', username: 'member', password: 'hash' }).returning().get()!;
	assignAppRoleToUser(admin.id, (await ensureAdminAppRole()).id);
	adminCookie = `${SESSION_COOKIE_NAME}=${createSession(admin.id, null, null)!.token}`;
	memberCookie = `${SESSION_COOKIE_NAME}=${createSession(member.id, null, null)!.token}`;
	app = fastify();
	app.setErrorHandler((error, _request, reply) => {
		const failure = error as { statusCode?: number; message: string };
		return reply.status(failure.statusCode ?? 500).send({ message: failure.message });
	});
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/auth.ts')).default);
	await app.register((await import('@/routes/v1/invites.ts')).default);
	await app.register((await import('@/routes/v1/invites/root.ts')).default);
	await app.ready();
});

afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});

const invite = () => createInvite({ actor: { actorAuthMethod: 'system' } });
const register = (username: string, inviteCode?: string) =>
	app.inject({
		method: 'POST',
		url: '/api/v1/auth/register',
		payload: { username, password: 'a-long-test-password', inviteCode },
	});
const manage = (method: 'POST' | 'PATCH' | 'DELETE' | 'GET', path = '', payload?: object, cookieValue = adminCookie) =>
	app.inject({ method, url: `/api/v1/invites${path}`, headers: { cookie: cookieValue }, payload });

test('creation returns the token once, hashes storage, defaults to seven days, and does not expose secrets in reads or audit logs', async () => {
	const response = await manage('POST', '', {});
	expect(response.statusCode, response.body).toBe(200);
	const created = response.json<{ uuid: string; inviteCode: string; expiresAt: string }>();
	const stored = db.select().from(invites).where(eq(invites.uuid, created.uuid)).get()!;
	expect(stored.token_hash).toBe(hashInviteToken(created.inviteCode));
	expect(new Date(created.expiresAt).getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
	for (const path of ['', `/${created.uuid}`]) {
		const read = await manage('GET', path);
		expect(read.statusCode, read.body).toBe(200);
		expect(read.body).not.toContain(created.inviteCode);
		expect(read.body).not.toContain(stored.token_hash);
	}
	const logs = JSON.stringify(db.$client.prepare('SELECT * FROM audit_logs').all());
	expect(logs).not.toContain(created.inviteCode);
	expect(logs).not.toContain(stored.token_hash);
	expect((await manage('POST', '', {}, memberCookie)).statusCode).toBe(401);
	expect((await manage('GET', '', undefined, memberCookie)).statusCode).toBe(401);
});

test('requires an invite when signup is closed, rejects expired/revoked invites, and preserves revocation history', async () => {
	expect((await register('closed')).statusCode).toBe(403);
	const expired = invite();
	db.update(invites)
		.set({ expires_at: new Date(Date.now() - 1) })
		.where(eq(invites.uuid, expired.uuid))
		.run();
	expect((await register('expired', expired.inviteCode)).statusCode).toBe(403);
	const revoked = invite();
	expect((await manage('DELETE', `/${revoked.uuid}`)).statusCode).toBe(204);
	expect((await register('revoked', revoked.inviteCode)).statusCode).toBe(403);
	expect(db.select().from(invites).where(eq(invites.uuid, revoked.uuid)).get()?.revoked_at).toBeInstanceOf(Date);
	expect((await manage('PATCH', `/${revoked.uuid}`, { expiresAt: null })).statusCode).toBe(409);
});

test('edits expiry and rejects empty/past-date updates', async () => {
	const created = invite();
	expect((await manage('PATCH', `/${created.uuid}`, {})).statusCode).toBe(400);
	expect((await manage('PATCH', `/${created.uuid}`, { expiresAt: '2000-01-01T00:00:00Z' })).statusCode).toBe(400);
	expect((await manage('PATCH', `/${created.uuid}`, { expiresAt: null })).json()).toMatchObject({ expiresAt: null });
});

test('only one concurrent registration redeems an invite and creates a default-role user', async () => {
	const created = invite();
	const responses = await Promise.all([
		register('racer_one', created.inviteCode),
		register('racer_two', created.inviteCode),
	]);
	expect(responses.filter((response) => response.statusCode === 200)).toHaveLength(1);
	expect(responses.filter((response) => [403, 409].includes(response.statusCode))).toHaveLength(1);
	const winner = responses.find((response) => response.statusCode === 200)!;
	expect(winner.json()).toMatchObject({ user: { roles: [{ name: 'user' }], permissions: { canManageUsers: false } } });
	const stored = db.select().from(invites).where(eq(invites.uuid, created.uuid)).get()!;
	expect(stored.redeemed_at).toBeInstanceOf(Date);
	expect((await register('reuse', created.inviteCode)).statusCode).toBe(403);
	expect((await manage('PATCH', `/${created.uuid}`, { expiresAt: null })).statusCode).toBe(409);
	db.delete(users).where(eq(users.id, stored.invitee_id!)).run();
	expect((await register('after_delete', created.inviteCode)).statusCode).toBe(403);
	expect(db.select().from(invites).where(eq(invites.uuid, created.uuid)).get()?.redeemed_at).toBeInstanceOf(Date);
});

test('rolls back both account and redemption if account setup fails', async () => {
	const created = invite();
	db.$client.exec(
		"CREATE TRIGGER fail_signup BEFORE INSERT ON audit_logs WHEN NEW.action = 'user.signed_up' BEGIN SELECT RAISE(ABORT, 'test failure'); END",
	);
	try {
		expect((await register('rollback', created.inviteCode)).statusCode).toBe(500);
		expect(db.select().from(users).where(eq(users.username, 'rollback')).get()).toBeUndefined();
		expect(db.select().from(invites).where(eq(invites.uuid, created.uuid)).get()).toMatchObject({
			redeemed_at: null,
			invitee_id: null,
		});
	} finally {
		db.$client.exec('DROP TRIGGER fail_signup');
	}
	expect((await register('rollback', created.inviteCode)).statusCode).toBe(200);
});

test('public signup still validates and consumes a supplied invite', async () => {
	const { settings } = await import('@/db/schema/settings.ts');
	db.insert(settings)
		.values({ key: 'registrationEnabled', value: { value: true } })
		.run();
	const created = invite();
	expect((await register('public_invited', created.inviteCode)).statusCode).toBe(200);
	expect((await register('public_invalid', 'invalid')).statusCode).toBe(403);
	expect((await register('public_uninvited')).statusCode).toBe(200);
	expect(db.select().from(invites).where(eq(invites.uuid, created.uuid)).get()?.redeemed_at).toBeInstanceOf(Date);
});

test('the CLI emits a usable link with an expiry override and rejects invalid arguments without creating invites', () => {
	const cwd = fileURLToPath(new URL('../..', import.meta.url));
	const run = (...args: string[]) =>
		execFileSync(process.execPath, ['--import=tsx', 'src/invite.ts', ...args], {
			cwd,
			env: { ...process.env, NODE_ENV: 'test' },
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		});
	const link = new URL(run('--origin', 'https://files.example.com', '--expires-in', '2').trim());
	expect(link.origin).toBe('https://files.example.com');
	expect(link.pathname).toBe('/register');
	const stored = db
		.select()
		.from(invites)
		.where(eq(invites.token_hash, hashInviteToken(link.searchParams.get('invite')!)))
		.get()!;
	expect(stored.user_id).toBeNull();
	expect(stored.expires_at!.getTime() - Date.now()).toBeGreaterThan(1.9 * 86_400_000);
	const count = db.select().from(invites).all().length;
	expect(() => run('--expires-in', '-1')).toThrow();
	expect(() => run('--origin', 'not-a-url')).toThrow();
	expect(db.select().from(invites).all()).toHaveLength(count);
});

test('an invitation issued by a subsequently banned administrator cannot create an account', async () => {
	const issued = await manage('POST', '', {});
	expect(issued.statusCode).toBe(200);
	db.update(users).set({ banned: true }).where(eq(users.username, 'admin')).run();
	try {
		const signup = await register('revocation_check', issued.json().inviteCode);
		expect(signup.statusCode).toBe(409);
		expect(db.select().from(users).where(eq(users.username, 'revocation_check')).get()).toBeUndefined();
	} finally {
		db.update(users).set({ banned: false }).where(eq(users.username, 'admin')).run();
	}
});

test('invites cannot grant a default role that exceeds the issuing credential at creation or redemption', async () => {
	const { roles, rolesToUsers } = await import('@/db/schema/roles.ts');
	const { ensureDefaultAppRole } = await import('@/services/role.ts');
	const defaultRole = await ensureDefaultAppRole();
	const member = db.select().from(users).where(eq(users.uuid, 'member')).get()!;
	const issuer = db
		.insert(roles)
		.values({ uuid: 'invite-manager', name: 'invite-manager', can_manage_users: true })
		.returning()
		.get()!;
	db.insert(rolesToUsers).values({ role_id: issuer.id, user_id: member.id }).run();
	const issued = await manage('POST', '', {}, memberCookie);
	expect(issued.statusCode, issued.body).toBe(200);
	db.update(roles).set({ can_manage_settings: true }).where(eq(roles.id, defaultRole.id)).run();
	try {
		expect((await manage('POST', '', {}, memberCookie)).statusCode).toBe(403);
		expect((await register('ceiling_check', issued.json().inviteCode)).statusCode).toBe(409);
		expect(db.select().from(users).where(eq(users.username, 'ceiling_check')).get()).toBeUndefined();
	} finally {
		db.update(roles).set({ can_manage_settings: false }).where(eq(roles.id, defaultRole.id)).run();
	}
});
