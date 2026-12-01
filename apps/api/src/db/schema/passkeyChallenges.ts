import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const passkeyChallenges = sqliteTable('passkey_challenges', {
	key_hash: text('key_hash').primaryKey(),
	challenge: text('challenge').notNull(),
	expires_at: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
});
