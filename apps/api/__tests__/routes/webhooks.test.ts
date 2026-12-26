import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import fastify from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { roles, rolesToUsers } from '@/db/schema/roles.ts';
import { users } from '@/db/schema/users.ts';
import { deliveries, webhooks } from '@/db/schema/webhooks.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(tmpdir() + '/chibisafe-webhooks-');
const app = fastify();
const base = '/api/v1/admin/webhooks';
let db: (typeof import('@/db/db.ts'))['db'];
let headers: { cookie: string };
let manager: { cookie: string };
let managerId: number;
let adminId: number;
beforeAll(async () => {
	process.env.DATABASE_FILE = directory + '/test.db';
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { createSession } = await import('@/services/session.ts');
	for (const name of ['admin', 'manager']) {
		const role = db
			.insert(roles)
			.values({ uuid: name, name, can_manage_settings: true, can_manage_users: name === 'manager', storage_quota: 100 })
			.returning()
			.get();
		const user = db.insert(users).values({ uuid: name, username: name, password: 'unused' }).returning().get();
		db.insert(rolesToUsers).values({ role_id: role.id, user_id: user.id }).run();
		const session = { cookie: SESSION_COOKIE_NAME + '=' + createSession(user.id, null, null)!.token };
		if (name === 'admin') {
			headers = session;
			adminId = user.id;
		} else {
			manager = session;
			managerId = user.id;
		}
	}
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/webhooks.ts')).default);
	await app.ready();
});
afterAll(async () => {
	await app.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});
const payload = {
	kind: 'json',
	name: 'test',
	enabled: true,
	events: ['file.uploaded', 'storage.threshold_reached'],
	url: 'https://example.com/private-token',
};
test('only admin sessions can access webhooks and unsafe destinations are rejected', async () => {
	expect((await app.inject({ url: base })).statusCode).toBe(401);
	expect((await app.inject({ url: base, headers: manager })).statusCode).toBe(403);
	expect((await app.inject({ url: base, headers: manager, method: 'POST', payload })).statusCode).toBe(403);
	const { createApiKey } = await import('@/services/apiKey.ts');
	const key = createApiKey(adminId, {});
	expect((await app.inject({ url: base, headers: { 'x-api-key': key.plainText } })).statusCode).toBe(403);
	const { createSession, createImpersonationSession } = await import('@/services/session.ts');
	const parent = createSession(managerId, null, null)!;
	const impersonated = createImpersonationSession(managerId, adminId, parent.id, null, null)!;
	expect(
		(await app.inject({ url: base, headers: { cookie: SESSION_COOKIE_NAME + '=' + impersonated.token } })).statusCode,
	).toBe(403);
	for (const url of [
		'http://example.org',
		'https://127.0.0.1',
		'https://[::1]',
		'https://user:pass@example.org',
		'https://example.org:9000',
	]) {
		expect((await app.inject({ url: base, headers, method: 'POST', payload: { ...payload, url } })).statusCode).toBe(
			400,
		);
	}
});
test('filters events, signs exact bytes, retries failures and protects credentials', async () => {
	const { deliverNext, enqueueWebhook, webhookPayload, sendWebhook } = await import('@/services/webhooks.ts');
	const created = await app.inject({ url: base, headers, method: 'POST', payload });
	expect(created.statusCode).toBe(201);
	const { id, secret } = created.json();
	const url = base + '/' + id;
	const list = await app.inject({ url: base, headers });
	expect(list.body).not.toContain('private-token');
	expect(list.body).not.toContain(secret);
	expect(list.json()[0].host).toBe('example.com');
	enqueueWebhook('file.deleted', 'ignored');
	expect(await deliverNext()).toBe(false);
	expect((await app.inject({ url: url + '/test', method: 'POST', headers })).statusCode).toBe(200);
	const hook = db.select().from(webhooks).get()!;
	const job = db.select().from(deliveries).get()!;
	await expect(sendWebhook({ ...hook, url: 'https://127.0.0.1' }, job)).rejects.toThrow('public internet addresses');
	const signed = webhookPayload(hook, job);
	expect(signed.headers['x-chibisafe-signature']).toBe(
		'sha256=' + createHmac('sha256', secret).update(signed.body).digest('hex'),
	);
	expect(JSON.parse(webhookPayload({ ...hook, kind: 'discord' }, job).body).embeds[0].title).toBe('Webhook test');
	expect(webhookPayload({ ...hook, kind: 'ntfy' }, job).headers.title).toBe('Webhook test');
	await deliverNext(async () => 503);
	expect(db.select().from(deliveries).get()!.due).toBeGreaterThan(Date.now());
	expect(await deliverNext()).toBe(false);
	db.update(deliveries).set({ due: 0 }).run();
	await deliverNext(async () => 400);
	const retry = () => app.inject({ url: url + '/retry/' + job.id, headers, method: 'POST' });
	expect((await retry()).statusCode).toBe(200);
	await deliverNext(async () => 204);
	expect((await retry()).statusCode).toBe(404);
	const { insertFile } = await import('@/util/processFile.ts');
	insertFile({ uuid: 'file', filename: 'file.jpg', fileSize: 90, hash: 'abc', identifier: 'file', userId: managerId });
	expect(
		db
			.select()
			.from(deliveries)
			.all()
			.map((row) => row.event),
	).toEqual(['webhook.test', 'storage.threshold_reached', 'file.uploaded']);
	expect(
		(
			await app.inject({
				url,
				headers,
				method: 'PUT',
				payload: { name: 'disabled', enabled: false, events: payload.events },
			})
		).statusCode,
	).toBe(200);
	expect(await deliverNext()).toBe(false);
	expect((await app.inject({ url, headers, method: 'DELETE' })).statusCode).toBe(200);
	expect(db.select().from(deliveries).all()).toEqual([]);
});
