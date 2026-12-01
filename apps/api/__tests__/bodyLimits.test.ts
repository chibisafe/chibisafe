import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';

test('the production app bounds JSON bodies without applying that bound to streamed multipart files', async () => {
	const directory = mkdtempSync(join(tmpdir(), 'files-body-limits-'));
	process.env.DATABASE_FILE = join(directory, 'test.db');
	const { db } = await import('@/db/db.ts');
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) });
	const { buildApp } = await import('@/app.ts');
	const app = await buildApp();
	app.post('/multipart-limit-check', async (request) => {
		const file = await request.file();
		if (!file) return { bytes: 0 };
		let bytes = 0;
		for await (const chunk of file.file) bytes += chunk.length;
		return { bytes };
	});
	try {
		const bytes = 2 * 1_024 * 1_024;
		const oversized = await app.inject({
			method: 'POST',
			url: '/api/v1/auth/login',
			payload: { username: 'a'.repeat(bytes), password: 'irrelevant' },
		});
		expect(oversized.statusCode).toBe(413);
		const multipart = await app.inject({
			method: 'POST',
			url: '/multipart-limit-check',
			headers: { 'content-type': 'multipart/form-data; boundary=audit' },
			payload: `--audit\r\nContent-Disposition: form-data; name="file"; filename="large.txt"\r\nContent-Type: text/plain\r\n\r\n${'a'.repeat(bytes)}\r\n--audit--\r\n`,
		});
		expect(multipart.statusCode, multipart.body).toBe(200);
		expect(multipart.json()).toEqual({ bytes });
	} finally {
		await app.close();
		rmSync(directory, { recursive: true, force: true });
		delete process.env.DATABASE_FILE;
	}
}, 15_000);
