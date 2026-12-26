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
const directory = mkdtempSync(join(tmpdir(), 'files-administration-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let adminCookie: string;
let memberCookie: string;
let userManagerCookie: string;
let roleManagerCookie: string;
let adminRoleUuid: string;
let memberId: number;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const { roles } = await import('@/db/schema/roles.ts');
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, ensureDefaultAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const adminRole = await ensureAdminAppRole();
	await ensureDefaultAppRole();
	adminRoleUuid = db.select().from(roles).where(eq(roles.id, adminRole.id)).get()!.uuid;
	for (const name of ['admin', 'member', 'user-manager', 'role-manager']) {
		const user = db.insert(users).values({ uuid: name, username: name, password: 'hash' }).returning().get()!;
		const token = `${SESSION_COOKIE_NAME}=${createSession(user.id, null, null)!.token}`;
		if (name === 'admin') {
			adminCookie = token;
			assignAppRoleToUser(user.id, adminRole.id);
		} else if (name === 'member') {
			memberCookie = token;
			memberId = user.id;
		} else {
			const role = db
				.insert(roles)
				.values({
					uuid: name,
					name,
					can_manage_users: name === 'user-manager',
					can_manage_roles: name === 'role-manager',
				})
				.returning()
				.get()!;
			assignAppRoleToUser(user.id, role.id);
			if (name === 'user-manager') userManagerCookie = token;
			else roleManagerCookie = token;
		}
	}
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	app.setErrorHandler((error, _request, reply) => {
		const e = error as { statusCode?: number; message: string };
		return reply.status(e.statusCode ?? 500).send({ message: e.message });
	});
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	for (const route of await Promise.all([
		import('@/routes/v1/files.ts'),
		import('@/routes/v1/users.ts'),
		import('@/routes/v1/users/roles.ts'),
		import('@/routes/v1/users/purge.ts'),
		import('@/routes/v1/users/me.ts'),
		import('@/routes/v1/roles.ts'),
		import('@/routes/v1/roles/root.ts'),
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
const request = (
	method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
	url: string,
	payload?: object,
	cookieValue = adminCookie,
) => app.inject({ method, url, payload, headers: { cookie: cookieValue } });

test('permissions independently protect user and role management', async () => {
	expect((await request('GET', '/api/v1/users', undefined, memberCookie)).statusCode).toBe(401);
	expect((await request('GET', '/api/v1/roles', undefined, memberCookie)).statusCode).toBe(401);
	expect((await request('GET', '/api/v1/users', undefined, userManagerCookie)).statusCode).toBe(200);
	expect((await request('GET', '/api/v1/roles', undefined, userManagerCookie)).statusCode).toBe(401);
	expect((await request('GET', '/api/v1/roles', undefined, roleManagerCookie)).statusCode).toBe(200);
	expect((await request('GET', '/api/v1/users', undefined, roleManagerCookie)).statusCode).toBe(401);
	expect(
		(await request('PUT', '/api/v1/users/member/roles', { uuids: [adminRoleUuid] }, userManagerCookie)).statusCode,
	).toBe(401);
	expect((await request('POST', '/api/v1/users/member/purge', undefined, userManagerCookie)).statusCode).toBe(401);
});
test('create users with default or selected roles without leaking the password', async () => {
	const body = { username: 'New_Account', password: 'a-long-initial-password' };
	const response = await request('POST', '/api/v1/users', body, userManagerCookie);
	expect(response.statusCode, response.body).toBe(200);
	expect(response.json()).toMatchObject({ username: 'new_account', roles: [{ name: 'user' }] });
	expect(response.body).not.toContain(body.password);
	expect((await request('POST', '/api/v1/users', body)).statusCode).toBe(400);
	expect(
		(
			await request(
				'POST',
				'/api/v1/users',
				{ ...body, username: 'denied', roleUuids: [adminRoleUuid] },
				userManagerCookie,
			)
		).statusCode,
	).toBe(401);
	expect(
		(await request('POST', '/api/v1/users', { ...body, username: 'invalid', roleUuids: ['missing'] })).statusCode,
	).toBe(400);
	const selected = await request('POST', '/api/v1/users', {
		...body,
		username: 'selected',
		roleUuids: ['user-manager'],
	});
	expect(selected.statusCode).toBe(200);
	expect(selected.json().roles).toEqual([{ uuid: 'user-manager', name: 'user-manager' }]);
});
test('role edits and assignment update effective permissions and quota, reject duplicate names', async () => {
	const created = await request('POST', '/api/v1/roles', {
		name: 'Uploader',
		storageQuota: 12345,
		permissions: { canUploadFiles: true, canManageFiles: false },
	});
	expect(created.statusCode).toBe(200);
	const role = created.json<{ uuid: string }>();
	expect((await request('POST', '/api/v1/roles', { name: 'Uploader' })).statusCode).toBe(400);
	expect((await request('POST', '/api/v1/roles', { name: ' ' })).statusCode).toBe(400);
	expect((await request('PUT', '/api/v1/users/member/roles', { uuids: [role.uuid, role.uuid] })).statusCode).toBe(204);
	const first = await request('GET', '/api/v1/users/me', undefined, memberCookie);
	expect(first.json()).toMatchObject({
		storageQuota: 12345,
		permissions: { canUploadFiles: true, canManageFiles: false },
	});
	expect(
		(
			await request('PATCH', `/api/v1/roles/${role.uuid}`, {
				name: 'Renamed',
				storageQuota: -1,
				permissions: { canUploadFiles: false },
			})
		).statusCode,
	).toBe(200);
	const updated = await request('GET', '/api/v1/users/me', undefined, memberCookie);
	expect(updated.json()).toMatchObject({
		storageQuota: -1,
		roles: [{ name: 'Renamed' }],
		permissions: { canUploadFiles: false },
	});
	expect((await request('PUT', '/api/v1/users/member/roles', { uuids: ['missing'] })).statusCode).toBe(400);
	expect((await request('GET', '/api/v1/users/member/roles')).json().roles[0].uuid).toBe(role.uuid);
	expect((await request('DELETE', `/api/v1/roles/${role.uuid}`)).statusCode).toBe(204);
	expect((await request('GET', '/api/v1/users/me', undefined, memberCookie)).json()).toMatchObject({
		storageQuota: 0,
		roles: [],
	});
});
test('delegated managers cannot edit, delete, or reassign roles and users that hold permissions they lack', async () => {
	const { roles } = await import('@/db/schema/roles.ts');
	const asRoleManager = (method: 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) =>
		request(method, url, payload, roleManagerCookie);
	const elevated = (
		await request('POST', '/api/v1/roles', { name: 'Elevated', permissions: { canManageSettings: true } })
	).json<{ uuid: string }>();
	for (const uuid of [adminRoleUuid, elevated.uuid, 'user-manager']) {
		for (const payload of [{ storageQuota: 5 }, { name: 'Hijacked' }, { permissions: { canManageSettings: false } }]) {
			const response = await asRoleManager('PATCH', `/api/v1/roles/${uuid}`, payload);
			expect(response.statusCode, response.body).toBe(403);
		}
		expect((await asRoleManager('DELETE', `/api/v1/roles/${uuid}`)).statusCode).toBe(403);
	}
	expect(db.select().from(roles).where(eq(roles.uuid, adminRoleUuid)).get()).toMatchObject({
		name: 'admin',
		storage_quota: -1,
		can_manage_settings: true,
	});
	expect((await asRoleManager('PUT', '/api/v1/users/admin/roles', { uuids: [] })).statusCode).toBe(403);
	expect((await asRoleManager('PUT', '/api/v1/users/user-manager/roles', { uuids: [] })).statusCode).toBe(403);
	expect((await request('GET', '/api/v1/users/admin/roles')).json().roles).toEqual([
		{ uuid: adminRoleUuid, name: 'admin' },
	]);

	// A user and file manager without the target's remaining permissions cannot purge their content.
	const { users } = await import('@/db/schema/users.ts');
	const { createApiKey } = await import('@/services/apiKey.ts');
	const adminId = db.select().from(users).where(eq(users.uuid, 'admin')).get()!.id;
	const purgeKey = createApiKey(adminId, {
		permissions: JSON.stringify({ app: ['canManageUsers', 'canManageFiles'] }),
	}).plainText;
	const purge = (uuid: string) =>
		app.inject({ method: 'POST', url: `/api/v1/users/${uuid}/purge`, headers: { 'x-api-key': purgeKey } });
	expect((await purge('admin')).statusCode).toBe(403);
	expect((await purge('member')).statusCode).toBe(204);

	// Roles and users the actor fully dominates stay manageable.
	const plain = (await request('POST', '/api/v1/roles', { name: 'Plain' })).json<{ uuid: string }>();
	expect((await asRoleManager('PATCH', `/api/v1/roles/${plain.uuid}`, { storageQuota: 5 })).statusCode).toBe(200);
	expect((await asRoleManager('PUT', '/api/v1/users/member/roles', { uuids: [plain.uuid] })).statusCode).toBe(204);
	expect((await asRoleManager('PUT', '/api/v1/users/member/roles', { uuids: [] })).statusCode).toBe(204);
	expect((await asRoleManager('DELETE', `/api/v1/roles/${plain.uuid}`)).statusCode).toBe(204);
	expect((await request('DELETE', `/api/v1/roles/${elevated.uuid}`)).statusCode).toBe(204);
});
test('last management access is protected transactionally, including assignment and role deletion', async () => {
	// Remove auxiliary managers to leave one account capable of administration.
	const { rolesToUsers, roles } = await import('@/db/schema/roles.ts');
	const { users } = await import('@/db/schema/users.ts');
	for (const name of ['user-manager', 'role-manager', 'selected']) {
		const user = db.select().from(users).where(eq(users.username, name)).get()!;
		db.delete(rolesToUsers).where(eq(rolesToUsers.user_id, user.id)).run();
	}
	expect((await request('PUT', '/api/v1/users/admin/roles', { uuids: [] })).statusCode).toBe(400);
	const edited = await request('PATCH', `/api/v1/roles/${adminRoleUuid}`, {
		storageQuota: 7,
		permissions: { canManageRoles: false },
	});
	expect(edited.statusCode, edited.body).toBe(400);
	expect(db.select().from(roles).where(eq(roles.uuid, adminRoleUuid)).get()!.storage_quota).toBe(-1);
	for (const permission of ['canManageSettings', 'canManageFiles', 'canManageIPBans', 'canManageFolders']) {
		const stripped = await request('PATCH', `/api/v1/roles/${adminRoleUuid}`, { permissions: { [permission]: false } });
		expect(stripped.statusCode, stripped.body).toBe(400);
	}
	const created = (
		await request('POST', '/api/v1/roles', {
			name: 'Replacement',
			permissions: {
				canManageRoles: true,
				canManageUsers: true,
				canManageFiles: true,
				canManageFolders: true,
				canManageTags: true,
				canManageSettings: true,
				canManageIPBans: true,
			},
		})
	).json();
	expect((await request('PUT', '/api/v1/users/admin/roles', { uuids: [created.uuid] })).statusCode).toBe(204);
	expect((await request('DELETE', `/api/v1/roles/${created.uuid}`)).statusCode).toBe(400);
	expect((await request('GET', `/api/v1/roles/${created.uuid}`)).statusCode).toBe(200);
	await request('PUT', '/api/v1/users/admin/roles', { uuids: [adminRoleUuid] });
	expect((await request('DELETE', `/api/v1/roles/${created.uuid}`)).statusCode).toBe(204);
	expect((await request('DELETE', `/api/v1/roles/${adminRoleUuid}`)).statusCode).toBe(400);
	expect((await request('PATCH', `/api/v1/roles/${adminRoleUuid}`, { name: 'Renamed admin' })).statusCode).toBe(400);
});
test('purging user content preserves accounts and other owners, refreshes usage, and records an audit event', async () => {
	const { files, fileMetadata } = await import('@/db/schema/files.ts');
	const { folders, filesToFolders } = await import('@/db/schema/folders.ts');
	const { tags } = await import('@/db/schema/tags.ts');
	const { users } = await import('@/db/schema/users.ts');
	const { auditLogs } = await import('@/db/schema/auditLogs.ts');
	const adminId = db.select().from(users).where(eq(users.uuid, 'admin')).get()!.id;
	const owned = db
		.insert(files)
		.values({
			uuid: 'owned',
			identifier: 'owned',
			filename: 'owned.txt',
			path: 'uploads/administration-test-missing.txt',
			user_id: memberId,
		})
		.returning()
		.get()!;
	db.insert(fileMetadata)
		.values({
			uuid: 'metadata',
			file_id: owned.id,
			size: 99,
			hash: 'test-hash',
			ip: '127.0.0.1',
			original_filename: 'owned.txt',
		})
		.run();
	const preserved = db
		.insert(files)
		.values({
			uuid: 'preserved',
			identifier: 'preserved',
			filename: 'preserved.txt',
			path: 'uploads/administration-test-preserved.txt',
			user_id: adminId,
		})
		.returning()
		.get()!;
	const folder = db
		.insert(folders)
		.values({ uuid: 'owned-folder', name: 'Owned', user_id: memberId, is_nsfw: true })
		.returning()
		.get()!;
	db.insert(filesToFolders)
		.values([
			{ folder_id: folder.id, file_id: preserved.id },
			{ folder_id: folder.id, file_id: owned.id },
		])
		.run();
	db.insert(tags).values({ uuid: 'owned-tag', name: 'Owned', user_id: memberId }).run();
	const fileList = await request('GET', '/api/v1/files?scope=uploader&uploaderUuid=member&limit=20&offset=0');
	expect(fileList.statusCode, fileList.body).toBe(200);
	expect((await request('GET', '/api/v1/users/member/files')).statusCode).toBe(404);
	expect(fileList.json()).toMatchObject({
		count: 1,
		user: { uuid: 'member' },
		results: [{ uuid: 'owned', isNSFW: true }],
	});
	const { createApiKey } = await import('@/services/apiKey.ts');
	const usersKey = createApiKey(adminId, { permissions: JSON.stringify({ app: ['canManageUsers'] }) }).plainText;
	const managerFiles = await app.inject({
		method: 'GET',
		url: '/api/v1/files?scope=uploader&uploaderUuid=member',
		headers: { 'x-api-key': usersKey },
	});
	expect(managerFiles.statusCode, managerFiles.body).toBe(200);
	expect(managerFiles.json()).toMatchObject({
		count: 1,
		user: { uuid: 'member' },
		results: [{ fileMetadata: { originalFilename: 'owned.txt', hash: null, ip: null } }],
	});
	expect(
		(await app.inject({ method: 'GET', url: '/api/v1/files?scope=all', headers: { 'x-api-key': usersKey } }))
			.statusCode,
	).toBe(403);
	expect(fileList.json().user).not.toHaveProperty('id');
	expect((await request('GET', '/api/v1/users/me', undefined, memberCookie)).json().filesCount).toBe(1);
	expect(
		(await request('GET', '/api/v1/users')).json().results.find((user: { uuid: string }) => user.uuid === 'member')
			.storageQuotaUsed,
	).toBe(99);
	expect((await request('POST', '/api/v1/users/member/purge')).statusCode).toBe(204);
	expect((await request('GET', '/api/v1/users/me', undefined, memberCookie)).json()).toMatchObject({
		filesCount: 0,
		storageQuotaUsed: 0,
	});
	expect(
		(await request('GET', '/api/v1/users')).json().results.find((user: { uuid: string }) => user.uuid === 'member')
			.filesCount,
	).toBe(0);
	const emptyFiles = await request('GET', '/api/v1/files?scope=uploader&uploaderUuid=member');
	expect(emptyFiles.statusCode, emptyFiles.body).toBe(200);
	expect(emptyFiles.json()).toMatchObject({ count: 0, results: [] });
	expect(db.select().from(files).where(eq(files.id, preserved.id)).get()).toBeDefined();
	expect(db.select().from(folders).where(eq(folders.user_id, memberId)).all()).toEqual([]);
	expect(db.select().from(tags).where(eq(tags.user_id, memberId)).all()).toEqual([]);
	expect(db.select().from(auditLogs).where(eq(auditLogs.action, 'user.content.purged')).get()?.target_uuid).toBe(
		'member',
	);
});
