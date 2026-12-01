import type { Config } from 'drizzle-kit';
import { databaseFile, ensureDatabaseDirectory } from './src/db/databasePath.ts';

ensureDatabaseDirectory();

export default {
	schema: './src/db/schema/*.ts',
	out: './drizzle',
	dialect: 'sqlite',
	dbCredentials: {
		url: `file:${databaseFile}`,
	},
	strict: false,
} satisfies Config;
