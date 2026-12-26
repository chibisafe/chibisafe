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
	app.setErrorHandler((error, _request, reply) => {
		const failure = error as { statusCode?: number; message: string };
		return reply.code(failure.statusCode ?? 500).send({ message: failure.message });
	});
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
	expect(await sendWebhook({ ...hook, url: 'https://127.0.0.1' }, job)).toBe(403);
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

test('provider configuration and delivery use the expected wire formats without exposing credentials', async () => {
	const { insertFile } = await import('@/util/processFile.ts');
	insertFile({
		uuid: 'provider-file',
		filename: 'provider.jpg',
		fileSize: 1,
		hash: 'provider',
		identifier: 'provider',
		userId: managerId,
	});
	const { createServer } = await import('node:http');
	const { once } = await import('node:events');
	const { deliverNext, webhookPayload, sendWebhook, enqueueWebhook } = await import('@/services/webhooks.ts');
	const received: {
		method: string;
		url: string;
		auth?: string;
		key?: string | string[];
		body: Record<string, unknown>;
	}[] = [];
	let encrypted = false;
	const server = createServer(async (req, res) => {
		if (req.method === 'GET') {
			res
				.writeHead(encrypted ? 200 : 404)
				.end(JSON.stringify(encrypted ? { algorithm: 'encrypted' } : { errcode: 'M_NOT_FOUND' }));
			return;
		}
		let body = '';
		for await (const chunk of req) body += chunk;
		received.push({
			method: req.method!,
			url: req.url!,
			auth: req.headers.authorization,
			key: req.headers['x-gotify-key'],
			body: JSON.parse(body),
		});
		res.writeHead(200).end();
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	if (!address || typeof address === 'string') throw new Error('Missing local server');
	const origin = 'http://127.0.0.1:' + address.port;
	const previous = process.env.NOTIFICATION_TRUSTED_ORIGINS;
	try {
		process.env.NOTIFICATION_TRUSTED_ORIGINS = origin;
		for (const [kind, options] of [
			['matrix', { token: 'private-token', recipient: '!room:test' }],
			['signal', { sender: '+12125550123', recipient: '+12125550124', token: 'private-token' }],
			['gotify', { token: 'private-token' }],
			['apprise', { token: 'private-token' }],
			['slack', {}],
			['mattermost', {}],
			['telegram', { token: '123:private-token', recipient: '-100', topic: '17' }],
			['pushover', { token: 'private-token', recipient: 'user-key' }],
		] as const) {
			const fixed = kind === 'telegram' || kind === 'pushover';
			const created = await app.inject({
				url: base,
				headers,
				method: 'POST',
				payload: {
					...payload,
					kind,
					...(kind === 'mattermost' && {
						template: { title: '{{title}} by {{username}}', body: '**{{target}}** {{filename}}', color: '#abcdef' },
					}),
					url: fixed ? undefined : origin,
					options,
					details: ['username'],
				},
			});
			expect(created.statusCode).toBe(201);
			const url = base + '/' + created.json().id;
			const list = await app.inject({ url: base, headers });
			expect(list.body).not.toContain('private-token');
			expect(list.body).not.toContain('+12125550124');
			enqueueWebhook('file.uploaded', 'provider-file');
			const hook = db.select().from(webhooks).get()!;
			const job = db.select().from(deliveries).get()!;
			expect(job.context).toEqual({ username: 'manager' });
			if (fixed) {
				const data = JSON.parse(webhookPayload(hook, job).body);
				if (kind === 'telegram') {
					expect(data).toMatchObject({ chat_id: '-100', message_thread_id: 17 });
					expect(hook.url).toBe('https://api.telegram.org/bot123:private-token/sendMessage');
				} else {
					expect(data).toMatchObject({ user: 'user-key', token: 'private-token' });
					expect(hook.url).toBe('https://api.pushover.net/1/messages.json');
				}
			} else {
				delete process.env.NOTIFICATION_TRUSTED_ORIGINS;
				expect(await sendWebhook(hook, job)).toBe(403);
				process.env.NOTIFICATION_TRUSTED_ORIGINS = origin;
				await deliverNext();
				expect(db.select().from(deliveries).get()?.status).toBe(200);
				if (kind === 'matrix') {
					encrypted = true;
					expect(await sendWebhook(hook, job)).toBe(403);
					expect(received[0]).toMatchObject({
						method: 'PUT',
						auth: 'Bearer private-token',
						url: '/_matrix/client/v3/rooms/!room%3Atest/send/m.room.message/' + job.id,
						body: { msgtype: 'm.notice' },
					});
				}
			}
			await app.inject({ url, method: 'DELETE', headers });
		}
		expect(received).toHaveLength(6);
		expect(received[5]?.body).toMatchObject({
			attachments: [{ title: 'File uploaded by manager', text: '**provider-file**', color: '#abcdef' }],
		});
		expect(received[1]).toMatchObject({
			url: '/v2/send',
			body: { number: '+12125550123', recipients: ['+12125550124'] },
		});
		expect(received[2]).toMatchObject({ url: '/message', key: 'private-token' });
		expect(received[3]).toMatchObject({ url: '/notify/private-token', body: { title: 'File uploaded' } });
		expect(received[4]?.body.text).toContain('manager');
	} finally {
		if (previous === undefined) delete process.env.NOTIFICATION_TRUSTED_ORIGINS;
		else process.env.NOTIFICATION_TRUSTED_ORIGINS = previous;
		server.close();
	}
});

test('templates validate placeholders and can be edited and cleared without exposing credentials', async () => {
	for (const template of [{ body: '{{token}}' }, { color: 'red' }, { title: 'bad\nheader' }]) {
		expect(
			(await app.inject({ url: base, headers, method: 'POST', payload: { ...payload, template } })).statusCode,
		).toBe(400);
	}
	const created = await app.inject({ url: base, headers, method: 'POST', payload });
	const url = base + '/' + created.json().id;
	const { webhookPayload } = await import('@/services/webhooks.ts');
	await app.inject({ url: url + '/test', method: 'POST', headers });
	const job = db.select().from(deliveries).get()!;
	for (const template of [{ title: 'Alert', body: '{{event}} | {{username}}' }, null]) {
		const updated = await app.inject({
			url,
			method: 'PUT',
			headers,
			payload: { name: 'Updated', enabled: true, events: payload.events, template },
		});
		expect(updated.statusCode).toBe(200);
		expect((await app.inject({ url: base, headers })).json()[0].template).toEqual(template);
		const hook = db.select().from(webhooks).get()!;
		const data = JSON.parse(webhookPayload(hook, { ...job, context: { username: 'hidden' } }).body);
		if (template) expect(data).toMatchObject({ title: 'Alert', message: 'webhook.test |' });
		else expect(data).not.toHaveProperty('message');
	}
	await app.inject({ url, headers, method: 'DELETE' });
});

test('generic webhooks replace the entire signed JSON body with a structured template', async () => {
	const { webhookPayload } = await import('@/services/webhooks.ts');
	const template = {
		title: 'New {{event}}',
		body: 'File {{target}}',
		payload: {
			items: [
				{ name: '{{filename}}', owner: '{{username}}', reference: '{{id}}', info: '{{title}} / {{message}}' },
				false,
				42,
				null,
			],
		},
	};
	const settings = { name: 'Custom', enabled: true, events: payload.events, details: ['filename'], template };
	const create = (kind: string, custom: unknown) =>
		app.inject({
			url: base,
			headers,
			method: 'POST',
			payload: { ...payload, ...settings, kind, template: { ...template, payload: custom } },
		});
	for (const invalid of [{ key: '{{token}}' }, { '{{event}}': 'key' }, '{{id}}'.repeat(129), 'x'.repeat(65537)]) {
		expect((await create('json', invalid)).statusCode).toBe(400);
	}
	expect((await create('slack', template.payload)).statusCode).toBe(400);
	const slack = await app.inject({ url: base, headers, method: 'POST', payload: { ...payload, kind: 'slack' } });
	const slackUrl = base + '/' + slack.json().id;
	expect((await app.inject({ url: slackUrl, headers, method: 'PUT', payload: settings })).statusCode).toBe(400);
	await app.inject({ url: slackUrl, headers, method: 'DELETE' });
	const created = await create('json', template.payload);
	expect(created.statusCode).toBe(201);
	const url = base + '/' + created.json().id;
	expect((await app.inject({ url: base, headers })).json()[0].template).toEqual(template);
	await app.inject({ url: url + '/test', method: 'POST', headers });
	const filename = 'a"\n雪 {{username}}.jpg';
	const job = { ...db.select().from(deliveries).get()!, context: { filename, username: 'hidden' } };
	const render = () => webhookPayload(db.select().from(webhooks).get()!, job);
	const signed = render();
	expect(JSON.parse(signed.body)).toEqual({
		items: [
			{
				name: filename,
				owner: '',
				reference: job.eventId,
				info: 'New webhook.test / File Chibisafe test notification',
			},
			false,
			42,
			null,
		],
	});
	expect(signed.headers['x-chibisafe-signature']).toBe(
		'sha256=' + createHmac('sha256', created.json().secret).update(signed.body).digest('hex'),
	);
	for (const custom of [['{{event}}'], false, 0, null, '']) {
		expect(
			(await app.inject({ url, headers, method: 'PUT', payload: { ...settings, template: { payload: custom } } }))
				.statusCode,
		).toBe(200);
		expect(JSON.parse(render().body)).toEqual(Array.isArray(custom) ? ['webhook.test'] : custom);
	}
	await app.inject({ url, headers, method: 'DELETE' });
});
