import { extname } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { createDatabaseChangeTokenReader } from '@/db/changeToken.ts';
import { databaseFile, ensureDatabaseDirectory } from '@/db/databasePath.ts';
import { getSourceDomain } from '@/util/sourceDomain.ts';

const isProduction = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';

ensureDatabaseDirectory();
const sqlite = new Database(databaseFile);
sqlite.function('files_extension', { deterministic: true }, (filename: unknown) =>
	typeof filename === 'string' ? extname(filename).slice(1).toLowerCase() : '',
);
sqlite.function('files_casefold', { deterministic: true }, (value: unknown) =>
	typeof value === 'string' ? value.toLowerCase() : null,
);
sqlite.function('files_source_domain', { deterministic: true }, (source: unknown) =>
	getSourceDomain(typeof source === 'string' ? source : null),
);
sqlite.function('files_source_contains', { deterministic: true }, (source: unknown, query: unknown) =>
	typeof source === 'string' && typeof query === 'string'
		? Number(source.toLowerCase().includes(query.toLowerCase()))
		: 0,
);
sqlite.pragma('foreign_keys = ON');
sqlite.exec('PRAGMA journal_mode = WAL;');
sqlite.exec('PRAGMA busy_timeout = 3000;');

export const db = drizzle({ client: sqlite, logger: !(isProduction || isTest) });

// Webhook URLs and signing keys must stay out of development query logs.
export const webhookDb = drizzle({ client: sqlite, logger: false });

export const getDatabaseChangeToken = createDatabaseChangeTokenReader(sqlite);
