import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from '@/db/schema/users.ts';

export const apiKeys = sqliteTable(
	'api_keys',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uuid: text('uuid').notNull().unique(),
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		name: text('name'),
		start: text('start'),
		prefix: text('prefix'),
		key: text('key').notNull(),
		enabled: integer('enabled', { mode: 'boolean' }).default(true),
		expires_at: integer('expires_at', { mode: 'timestamp_ms' }),
		permissions: text('permissions'),
		metadata: text('metadata'),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [index('api_keys_idx_user_id').on(table.user_id), index('api_keys_idx_key').on(table.key)],
);
