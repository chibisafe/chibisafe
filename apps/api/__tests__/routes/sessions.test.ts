import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import { eq } from 'drizzle-orm';
import fastify, { type FastifyInstance } from 'fastify';
import { fastifyZodOpenApiPlugin, serializerCompiler, validatorCompiler } from 'fastify-zod-openapi';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import type { db as Db } from '@/db/db.ts';
import { migrate } from '@/db/runMigrations.ts';
import type { sessions as Sessions } from '@/db/schema/users.ts';
import type { createSession as CreateSession } from '@/services/session.ts';
import { SESSION_COOKIE_NAME } from '@/util/cookie.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-sessions-'));
let app: FastifyInstance;
let db: typeof Db;
let sessions: typeof Sessions;
let ownerId: number;
let otherCookie: string;
let createSession: typeof CreateSession;

beforeAll(async () => {
	process.env.DATABASE_FILE = join(directory, 'test.db');
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const { users, sessions: sessionTable } = await import('@/db/schema/users.ts');
	sessions = sessionTable;
	({ createSession } = await import('@/services/session.ts'));
	ownerId = db.insert(users).values({ uuid: 'owner', username: 'owner', password: 'hash' }).returning().get()!.id;
	const otherId = db.insert(users).values({ uuid: 'other', username: 'other', password: 'hash' }).returning().get()!.id;
	otherCookie = `${SESSION_COOKIE_NAME}=${createSession(otherId, null, null)!.token}`;
	app = fastify();
	app.setValidatorCompiler(validatorCompiler);
	app.setSerializerCompiler(serializerCompiler);
	await app.register(cookie);
	await app.register(fastifyZodOpenApiPlugin);
	await app.register((await import('@/routes/v1/sessions.ts')).default);
	await app.ready();
});

afterAll(async () => {
	await app?.close();
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	delete process.env.DATABASE_FILE;
});

const request = (method: 'GET' | 'DELETE', url: string, cookieValue?: string) =>
	app.inject({ method, url, headers: cookieValue ? { cookie: cookieValue } : {} });

test('lists only active sessions for the signed-in user, with the current session identified', async () => {
	const first = createSession(ownerId, '192.0.2.1', 'First browser')!;
	const second = createSession(ownerId, '192.0.2.2', 'Second browser')!;
	const expired = createSession(ownerId, null, null)!;
	db.update(sessions)
		.set({ expires_at: new Date(Date.now() - 1) })
		.where(eq(sessions.id, expired.id))
		.run();
	db.update(sessions)
		.set({ last_rotated_at: new Date(Date.now() - 4 * 86_400_000) })
		.where(eq(sessions.id, first.id))
		.run();
	const response = await request('GET', '/api/v1/auth/sessions', `${SESSION_COOKIE_NAME}=${first.token}`);
	expect(response.statusCode, response.body).toBe(200);
	expect(response.headers['cache-control']).toContain('no-store');
	expect(String(response.headers['set-cookie'])).toContain(`${SESSION_COOKIE_NAME}=`);
	expect(response.json()).toEqual([
		{
			id: second.id,
			ipAddress: '192.0.2.2',
			userAgent: 'Second browser',
			impersonated: false,
			createdAt: expect.any(String),
			expiresAt: expect.any(String),
			current: false,
		},
		{
			id: first.id,
			ipAddress: '192.0.2.1',
			userAgent: 'First browser',
			impersonated: false,
			createdAt: expect.any(String),
			expiresAt: expect.any(String),
			current: true,
		},
	]);
	expect(response.body).not.toContain(first.token);
	expect(response.body).not.toContain(second.token);
	expect((await request('GET', '/api/v1/auth/sessions', otherCookie)).json()).toHaveLength(1);
	expect((await request('GET', '/api/v1/auth/sessions')).statusCode).toBe(401);
});

test('revocation is scoped to the owner and signing out the current session clears its cookie', async () => {
	const current = createSession(ownerId, null, null)!;
	const remote = createSession(ownerId, null, null)!;
	const currentCookie = `${SESSION_COOKIE_NAME}=${current.token}`;
	const remoteCookie = `${SESSION_COOKIE_NAME}=${remote.token}`;
	const path = `/api/v1/auth/sessions/${remote.id}`;
	expect((await request('DELETE', path)).statusCode).toBe(401);
	expect((await request('DELETE', path, otherCookie)).statusCode).toBe(404);
	expect((await request('GET', '/api/v1/auth/sessions', remoteCookie)).statusCode).toBe(200);
	expect((await request('DELETE', path, currentCookie)).statusCode).toBe(204);
	expect((await request('GET', '/api/v1/auth/sessions', remoteCookie)).statusCode).toBe(401);
	expect((await request('DELETE', path, currentCookie)).statusCode).toBe(404);

	const self = await request('DELETE', `/api/v1/auth/sessions/${current.id}`, currentCookie);
	expect(self.statusCode).toBe(204);
	expect(self.headers['set-cookie']).toContainEqual(expect.stringContaining(`${SESSION_COOKIE_NAME}=`));
	expect((await request('GET', '/api/v1/auth/sessions', currentCookie)).statusCode).toBe(401);
});

test('API keys cannot list or revoke sign-in sessions', async () => {
	const { createApiKey } = await import('@/services/apiKey.ts');
	const key = createApiKey(ownerId, {}).plainText;
	const current = createSession(ownerId, null, null)!;
	const headers = { 'x-api-key': key, cookie: `${SESSION_COOKIE_NAME}=${current.token}` };
	expect((await app.inject({ method: 'GET', url: '/api/v1/auth/sessions', headers })).statusCode).toBe(401);
	expect((await app.inject({ method: 'DELETE', url: `/api/v1/auth/sessions/${current.id}`, headers })).statusCode).toBe(
		401,
	);
	expect((await request('GET', '/api/v1/auth/sessions', headers.cookie)).statusCode).toBe(200);
});
