import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sessions, users } from './users.ts';

export const twoFactor = sqliteTable('two_factor', {
	user_id: integer('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	encrypted_secret: text('encrypted_secret').notNull(),
	setup_session_id: integer('setup_session_id').references(() => sessions.id, { onDelete: 'cascade' }),
	setup_expires_at: integer('setup_expires_at', { mode: 'timestamp_ms' }),
	last_used_step: integer('last_used_step'),
	recovery_hashes: text('recovery_hashes', { mode: 'json' }).$type<string[]>(),
});
