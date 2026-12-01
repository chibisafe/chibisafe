import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { databaseFile } from '@/db/databasePath.ts';

const INITIAL_MIGRATION = '20260925183218_initial_schema';
const migrationSql = readFileSync(new URL(`../../drizzle/${INITIAL_MIGRATION}/migration.sql`, import.meta.url), 'utf8');
const migrationHash = createHash('sha256').update(migrationSql).digest('hex');
const timestamp = INITIAL_MIGRATION.slice(0, 14);
const migrationCreatedAt = Date.UTC(
	Number(timestamp.slice(0, 4)),
	Number(timestamp.slice(4, 6)) - 1,
	Number(timestamp.slice(6, 8)),
	Number(timestamp.slice(8, 10)),
	Number(timestamp.slice(10, 12)),
	Number(timestamp.slice(12, 14)),
);

type TableColumn = { readonly name: string; readonly type: string; readonly notnull: number; readonly pk: number };
type TableIndex = { readonly name: string; readonly unique: number };
type IndexColumn = { readonly name: string };
type ForeignKey = {
	readonly table: string;
	readonly from: string;
	readonly to: string;
	readonly on_update: string;
	readonly on_delete: string;
};

function tableNames(sqlite: Database.Database) {
	return (
		sqlite
			.prepare(
				"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'",
			)
			.all() as { name: string }[]
	).map(({ name }) => name);
}

function indexDefinitions(sqlite: Database.Database, table: string) {
	return (sqlite.pragma(`index_list("${table}")`) as TableIndex[])
		.filter(({ name }) => !name.startsWith('sqlite_autoindex_'))
		.map(({ name, unique }) => ({
			name,
			unique: Boolean(unique),
			columns: (sqlite.pragma(`index_info("${name}")`) as IndexColumn[]).map(({ name: column }) => column),
		}))
		.sort((left, right) => left.name.localeCompare(right.name));
}

function foreignKeys(sqlite: Database.Database, table: string) {
	return (sqlite.pragma(`foreign_key_list("${table}")`) as ForeignKey[])
		.map(({ table: target, from, to, on_update, on_delete }) => ({ target, from, to, on_update, on_delete }))
		.sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

const expected = new Database(':memory:');
const sqlite = new Database(databaseFile, { fileMustExist: true });
try {
	for (const statement of migrationSql.split('--> statement-breakpoint')) {
		if (statement.trim()) expected.exec(statement);
	}

	if (sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'").get()) {
		throw new Error('This database already has a migration journal');
	}

	const expectedTables = tableNames(expected).sort((left, right) => left.localeCompare(right));
	const actualTables = tableNames(sqlite).sort((left, right) => left.localeCompare(right));
	if (JSON.stringify(actualTables) !== JSON.stringify(expectedTables)) {
		throw new Error('Database tables differ from the initial migration; resolve schema drift before baselining');
	}

	for (const table of expectedTables) {
		const actualColumns = (sqlite.pragma(`table_info("${table}")`) as TableColumn[]).map(
			({ name, type, notnull, pk }) => ({ name, type: type.toLowerCase(), notnull, pk }),
		);
		const expectedColumns = (expected.pragma(`table_info("${table}")`) as TableColumn[]).map(
			({ name, type, notnull, pk }) => ({ name, type: type.toLowerCase(), notnull, pk }),
		);
		if (JSON.stringify(actualColumns) !== JSON.stringify(expectedColumns)) {
			throw new Error(`Columns differ in ${table}`);
		}
		if (JSON.stringify(indexDefinitions(sqlite, table)) !== JSON.stringify(indexDefinitions(expected, table))) {
			throw new Error(`Indexes differ in ${table}`);
		}
		if (JSON.stringify(foreignKeys(sqlite, table)) !== JSON.stringify(foreignKeys(expected, table))) {
			throw new Error(`Foreign keys differ in ${table}`);
		}
	}

	if (sqlite.pragma('integrity_check', { simple: true }) !== 'ok') {
		throw new Error('SQLite integrity check failed');
	}
	if ((sqlite.pragma('foreign_key_check') as unknown[]).length > 0) {
		throw new Error('SQLite foreign key check failed');
	}

	sqlite.transaction(() => {
		sqlite.exec(`CREATE TABLE __drizzle_migrations (
			id INTEGER PRIMARY KEY,
			hash text NOT NULL,
			created_at numeric,
			name text,
			applied_at TEXT
		)`);
		sqlite
			.prepare('INSERT INTO __drizzle_migrations (hash, created_at, name, applied_at) VALUES (?, ?, ?, ?)')
			.run(migrationHash, migrationCreatedAt, INITIAL_MIGRATION, new Date().toISOString());
	})();
	console.info('Existing SQLite schema matches the initial migration; baseline recorded.');
} finally {
	expected.close();
	sqlite.close();
}
