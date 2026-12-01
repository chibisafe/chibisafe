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
const storage = vi.hoisted(() => ({ removeDeletedFiles: vi.fn(async () => {}) }));
vi.mock('@/util/fileStorage.ts', () => storage);
const directory = mkdtempSync(join(tmpdir(), 'files-ip-bans-'));
let app: FastifyInstance;
let db: (typeof import('@/db/db.ts'))['db'];
let adminCookie: string;
let memberCookie: string;
let managerCookie: string;
let memberId: number;
beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users } = await import('@/db/schema/users.ts');
	const { roles } = await import('@/db/schema/roles.ts');
	const { createSession } = await import('@/services/session.ts');
	const { ensureAdminAppRole, assignAppRoleToUser } = await import('@/services/role.ts');
	const admin = db.insert(users).values({ uuid: 'admin', username: 'admin', password: 'hash' }).returning().get()!;
	const member = db.insert(users).values({ uuid: 'member', username: 'member', password: 'hash' }).returning().get()!;
	memberId = member.id;
	const manager = db
		.insert(users)
		.values({ uuid: 'manager', username: 'manager', password: 'hash' })
		.returning()
		.get()!;
	assignAppRoleToUser(admin.id, (await ensureAdminAppRole()).id);
	const role = db
		.insert(roles)
		.values({ uuid: 'ban-manager', name: 'Ban manager', can_manage_ip_bans: true })
		.returning()
		.get()!;
	assignAppRoleToUser(manager.id, role.id);
	adminCookie = `${SESSION_COOKIE_NAME}=${createSession(admin.id, null, null)!.token}`;
	memberCookie = `${SESSION_COOKIE_NAME}=${createSession(member.id, null, null)!.token}`;
	managerCookie = `${SESSION_COOKIE_NAME}=${createSession(manager.id, null, null)!.token}`;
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
		import('@/routes/v1/ipBans.ts'),
		import('@/routes/v1/ipBans/root.ts'),
		import('@/routes/v1/ipBans/files.ts'),
		import('@/routes/v1/ipBans/purge.ts'),
		import('@/routes/v1/files.ts'),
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
	method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
	url: string,
	payload?: object,
	cookieValue = adminCookie,
) => app.inject({ method, url, payload, headers: { cookie: cookieValue } });
test('permissions protect ban management and independently restrict purging', async () => {
	expect((await request('GET', '/api/v1/ip-bans', undefined, memberCookie)).statusCode).toBe(401);
	expect((await request('POST', '/api/v1/ip-bans', { ip: '192.0.2.1' }, memberCookie)).statusCode).toBe(401);
	const result = await request('POST', '/api/v1/ip-bans', { ip: '192.0.2.1' }, managerCookie);
	expect(result.statusCode).toBe(200);
	const uuid = result.json().uuid;
	expect((await request('GET', `/api/v1/ip-bans/${uuid}/files`, undefined, managerCookie)).statusCode).toBe(200);
	expect((await request('POST', `/api/v1/ip-bans/${uuid}/purge`, undefined, managerCookie)).statusCode).toBe(401);
	expect((await request('DELETE', `/api/v1/ip-bans/${uuid}`, undefined, memberCookie)).statusCode).toBe(401);
});
test('validates literals, handles duplicates, updates addresses and clears reasons', async () => {
	for (const ip of ['not-an-ip', '192.0.2.0/24', '999.1.1.1'])
		expect((await request('POST', '/api/v1/ip-bans', { ip })).statusCode).toBe(400);
	expect((await request('POST', '/api/v1/ip-bans', { ip: '192.0.2.1' })).statusCode).toBe(400);
	const created = await request('POST', '/api/v1/ip-bans', { ip: ' 2001:db8::1 ', reason: 'Abuse' });
	expect(created.statusCode).toBe(200);
	const uuid = created.json().uuid;
	expect((await request('PATCH', `/api/v1/ip-bans/${uuid}`, { ip: '192.0.2.1' })).statusCode).toBe(400);
	const updated = await request('PATCH', `/api/v1/ip-bans/${uuid}`, { ip: '2001:db8::2', reason: '' });
	expect(updated.statusCode).toBe(200);
	expect(updated.json()).toMatchObject({ ip: '2001:db8::2', reason: '' });
	expect((await request('PATCH', `/api/v1/ip-bans/${uuid}`, {})).statusCode).toBe(200);
	expect((await request('GET', '/api/v1/ip-bans')).headers['cache-control']).toBe('no-store');
	expect((await request('DELETE', `/api/v1/ip-bans/${uuid}`)).statusCode).toBe(204);
	const { auditLogs } = await import('@/db/schema/auditLogs.ts');
	expect(
		db
			.select()
			.from(auditLogs)
			.where(eq(auditLogs.target_uuid, uuid))
			.all()
			.map((row) => row.action),
	).toEqual(['ip_ban.created', 'ip_ban.updated', 'ip_ban.updated', 'ip_ban.deleted']);
});
test('purges only matching uploads including quarantine, invalidates owner views and preserves the ban', async () => {
	const { files, fileMetadata, quarantineFiles } = await import('@/db/schema/files.ts');
	const { folders, filesToFolders } = await import('@/db/schema/folders.ts');
	const { ipBans } = await import('@/db/schema/ipBans.ts');
	const target = await request('POST', '/api/v1/ip-bans', { ip: '198.51.100.1' });
	const uuid = target.json().uuid;
	const fixtures = ['owned', 'anonymous', 'unrelated'].map((name, index) => {
		const file = db
			.insert(files)
			.values({
				uuid: name,
				user_id: index === 1 ? null : memberId,
				identifier: name,
				filename: `${name}.png`,
				path: `uploads/${name}.png`,
			})
			.returning()
			.get()!;
		db.insert(fileMetadata)
			.values({
				uuid: `meta-${name}`,
				file_id: file.id,
				original_filename: `${name}.png`,
				mime_type: 'image/png',
				size: 1,
				hash: name,
				ip: index === 2 ? '198.51.100.2' : '198.51.100.1',
			})
			.run();
		return file;
	});
	db.insert(quarantineFiles)
		.values({
			uuid: 'held',
			file_id: fixtures[1]!.id,
			identifier: 'held',
			filename: 'held.png',
			path: 'uploads/quarantine/held.png',
		})
		.run();
	const folder = db
		.insert(folders)
		.values({ uuid: 'folder', user_id: memberId, name: 'Shared folder', is_nsfw: true, zipped_at: new Date() })
		.returning()
		.get()!;
	db.insert(filesToFolders).values({ file_id: fixtures[0]!.id, folder_id: folder.id }).run();
	const associated = (await request('GET', `/api/v1/ip-bans/${uuid}/files`)).json();
	expect(associated.count).toBe(2);
	expect(associated.results.find((file: { uuid: string }) => file.uuid === 'owned').isNSFW).toBe(true);
	expect((await request('GET', '/api/v1/files', undefined, memberCookie)).json().count).toBe(2);
	expect((await request('POST', `/api/v1/ip-bans/${uuid}/purge`)).statusCode).toBe(204);
	expect((await request('GET', '/api/v1/files', undefined, memberCookie)).json().count).toBe(1);
	expect(
		db
			.select()
			.from(files)
			.all()
			.map((file) => file.uuid),
	).toEqual(['unrelated']);
	expect(db.select().from(ipBans).where(eq(ipBans.uuid, uuid)).get()).toBeDefined();
	expect(db.select().from(folders).where(eq(folders.id, folder.id)).get()!.zipped_at).toBeNull();
	expect(storage.removeDeletedFiles).toHaveBeenCalledWith(
		expect.arrayContaining([
			{ identifier: 'owned', path: 'uploads/owned.png' },
			{ identifier: 'anonymous', path: 'uploads/anonymous.png' },
		]),
		[{ path: 'uploads/quarantine/held.png' }],
	);
	expect((await request('POST', `/api/v1/ip-bans/${uuid}/purge`)).statusCode).toBe(204);
});
