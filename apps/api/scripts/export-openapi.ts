import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outputPath = process.argv[2];
if (!outputPath) throw new Error('Usage: pnpm run export:openapi <output.json>');

const tempDirectory = await mkdtemp(join(tmpdir(), 'chibisafe-openapi-'));
try {
	process.env.DATABASE_FILE = join(tempDirectory, 'openapi.db');
	process.env.NODE_ENV = 'production';
	process.env.PUBLIC_ORIGIN = 'https://files.example.com';
	process.env.TRUSTED_ORIGINS = process.env.PUBLIC_ORIGIN;
	process.env.LOG_LEVEL = 'warn';

	await import('../src/db/migrate.ts');
	const { buildApp } = await import('../src/app.ts');
	const app = await buildApp();
	try {
		const response = await app.inject({ method: 'GET', url: '/api/docs/json' });
		if (response.statusCode !== 200) throw new Error(`OpenAPI endpoint returned HTTP ${response.statusCode}`);
		await writeFile(outputPath, `${JSON.stringify(response.json<unknown>(), null, 2)}\n`);
	} finally {
		await app.close();
	}
} finally {
	await rm(tempDirectory, { recursive: true, force: true });
}
