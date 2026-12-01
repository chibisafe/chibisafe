import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test';
import { migrate } from '@/db/runMigrations.ts';
import { allSettingsSchema } from '@/schemas/settings.ts';

const directory = mkdtempSync(join(tmpdir(), 'files-settings-cache-'));
const databasePath = join(directory, 'test.db');
const previousDatabase = process.env.DATABASE_FILE;
let db: (typeof import('@/db/db.ts'))['db'];
let settings: (typeof import('@/db/schema/settings.ts'))['settings'];
let getSetting: (typeof import('@/util/settings.ts'))['getSetting'];

beforeAll(async () => {
	process.env.DATABASE_FILE = databasePath;
	({ db } = await import('@/db/db.ts'));
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	({ settings } = await import('@/db/schema/settings.ts'));
	({ getSetting } = await import('@/util/settings.ts'));
});

afterAll(() => {
	db?.$client.close();
	rmSync(directory, { recursive: true, force: true });
	if (previousDatabase === undefined) delete process.env.DATABASE_FILE;
	else process.env.DATABASE_FILE = previousDatabase;
});

test('shares one parsed settings snapshot across repeated and concurrent reads', async () => {
	const parse = vi.spyOn(allSettingsSchema, 'parse');
	try {
		expect(
			await Promise.all([getSetting('siteName'), getSetting('registrationEnabled'), getSetting('uploadMaxSize')]),
		).toEqual(['change me', false, 1_073_741_824]);
		expect(await getSetting('siteName')).toBe('change me');
		expect(parse).toHaveBeenCalledTimes(1);
	} finally {
		parse.mockRestore();
	}
});

test('refreshes after local setting writes and deletion, and isolates mutable array results', async () => {
	db.insert(settings)
		.values({ key: 'uploadDisallowedFileExtensions', value: { type: 'array', value: ['exe'] } })
		.run();
	const extensions = await getSetting('uploadDisallowedFileExtensions');
	extensions.push('png');
	expect(await getSetting('uploadDisallowedFileExtensions')).toEqual(['exe']);
	db.update(settings)
		.set({ value: { type: 'array', value: ['bat'] } })
		.where(eq(settings.key, 'uploadDisallowedFileExtensions'))
		.run();
	expect(await getSetting('uploadDisallowedFileExtensions')).toEqual(['bat']);
	db.delete(settings).where(eq(settings.key, 'uploadDisallowedFileExtensions')).run();
	expect(await getSetting('uploadDisallowedFileExtensions')).toEqual([]);
});

test('observes settings changed by another database connection without an explicit revision bump', async () => {
	expect(await getSetting('siteName')).toBe('change me');
	const secondary = new Database(databasePath);
	try {
		secondary
			.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
			.run('siteName', JSON.stringify({ type: 'string', value: 'External name' }));
		expect(await getSetting('siteName')).toBe('External name');
	} finally {
		secondary.close();
		db.delete(settings).where(eq(settings.key, 'siteName')).run();
	}
});

test('does not retain an uncommitted settings snapshot after rollback', async () => {
	expect(await getSetting('siteName')).toBe('change me');
	db.$client.exec('BEGIN');
	try {
		db.insert(settings)
			.values({ key: 'siteName', value: { type: 'string', value: 'Temporary name' } })
			.run();
		expect(await getSetting('siteName')).toBe('Temporary name');
	} finally {
		db.$client.exec('ROLLBACK');
	}
	expect(await getSetting('siteName')).toBe('change me');
});
