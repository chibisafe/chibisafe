import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { databaseFile, ensureDatabaseDirectory } from '@/db/databasePath.ts';
import { migrate } from '@/db/runMigrations.ts';

ensureDatabaseDirectory();
const sqlite = new Database(databaseFile);
sqlite.pragma('foreign_keys = ON');
sqlite.pragma('busy_timeout = 3000');

const existingTables = sqlite
	.prepare(
		"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'",
	)
	.all();
const hasMigrationJournal = sqlite
	.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
	.get();

if (existingTables.length > 0 && !hasMigrationJournal) {
	sqlite.close();
	throw new Error('Existing database has no migration journal. Back it up and run the documented baseline command.');
}

const db = drizzle({ client: sqlite, logger: false });
try {
	// Drizzle rebuilds SQLite tables when a column default changes. Foreign keys must be
	// disabled before its transaction begins, or dropping a parent table cascades data away.
	sqlite.pragma('foreign_keys = OFF');
	migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
	const violations = sqlite.prepare('PRAGMA foreign_key_check').all();
	if (violations.length > 0) {
		throw new Error(`Database migration left ${violations.length} foreign key violation(s).`);
	}
} finally {
	sqlite.pragma('foreign_keys = ON');
	sqlite.close();
}
