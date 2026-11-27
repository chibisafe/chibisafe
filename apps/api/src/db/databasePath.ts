import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const defaultFile = process.env.NODE_ENV === 'test' ? '../../database/test.db' : '../../database/local.db';

export const databaseFile = resolve(process.env.DATABASE_FILE ?? defaultFile);

export function ensureDatabaseDirectory() {
	mkdirSync(dirname(databaseFile), { recursive: true });
}
