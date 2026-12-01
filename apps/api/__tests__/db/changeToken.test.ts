import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test } from 'vite-plus/test';
import { createDatabaseChangeTokenReader } from '@/db/changeToken.ts';

test('invalidates a cache key after writes from this or another SQLite connection', () => {
	const directory = mkdtempSync(join(tmpdir(), 'files-cache-'));
	const databasePath = join(directory, 'cache.db');
	const primary = new Database(databasePath);
	const secondary = new Database(databasePath);

	try {
		primary.exec('CREATE TABLE probe (value TEXT)');
		const token = createDatabaseChangeTokenReader(primary);
		const initial = token();
		expect(token()).toBe(initial);

		primary.prepare('INSERT INTO probe (value) VALUES (?)').run('local');
		const afterLocalWrite = token();
		expect(afterLocalWrite).not.toBe(initial);

		secondary.prepare('INSERT INTO probe (value) VALUES (?)').run('external');
		const afterExternalWrite = token();
		expect(afterExternalWrite).not.toBe(afterLocalWrite);
		expect(token()).toBe(afterExternalWrite);

		// A new API process must not reuse response keys from a prior connection.
		expect(createDatabaseChangeTokenReader(primary)()).not.toBe(afterExternalWrite);
	} finally {
		secondary.close();
		primary.close();
		rmSync(directory, { recursive: true, force: true });
	}
});
