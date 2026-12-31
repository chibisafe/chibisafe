import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';

test('rate-limited requests return 429 instead of 500', async () => {
	const directory = mkdtempSync(join(tmpdir(), 'files-rate-limit-'));
	const previousDatabase = process.env.DATABASE_FILE;
	const previousOrigin = process.env.PUBLIC_ORIGIN;
	process.env.DATABASE_FILE = join(directory, 'test.db');
	process.env.PUBLIC_ORIGIN = 'http://localhost:3001';
	const { db } = await import('@/db/db.ts');
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
	const { buildApp } = await import('@/app.ts');
	const app = await buildApp();
	app.get('/rate-limit-check', { config: { rateLimit: { max: 1, timeWindow: '1 minute' } } }, async () => ({
		ok: true,
	}));

	try {
		const first = await app.inject({ url: '/rate-limit-check' });
		expect(first.statusCode, first.body).toBe(200);
		const limited = await app.inject({ url: '/rate-limit-check' });
		expect(limited.statusCode, limited.body).toBe(429);
		expect(limited.json()).toEqual({ message: 'Too many requests' });
		expect(limited.headers['retry-after']).toBeDefined();

		const payload = {
			client_name: 'Rate limit test client',
			redirect_uris: ['https://client.example/callback'],
		};
		for (let index = 0; index < 10; index++) {
			const registered = await app.inject({
				method: 'POST',
				url: '/api/oauth/register',
				payload,
			});
			expect(registered.statusCode, registered.body).toBe(201);
		}
		const oauthLimited = await app.inject({
			method: 'POST',
			url: '/api/oauth/register',
			payload,
		});
		expect(oauthLimited.statusCode, oauthLimited.body).toBe(429);
		expect(oauthLimited.json()).toMatchObject({ error: expect.any(String) });
		expect(oauthLimited.headers['retry-after']).toBeDefined();
	} finally {
		await app.close();
		rmSync(directory, { recursive: true, force: true });
		if (previousDatabase === undefined) delete process.env.DATABASE_FILE;
		else process.env.DATABASE_FILE = previousDatabase;
		if (previousOrigin === undefined) delete process.env.PUBLIC_ORIGIN;
		else process.env.PUBLIC_ORIGIN = previousOrigin;
	}
}, 60_000);
