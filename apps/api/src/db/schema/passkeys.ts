import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from '@/db/schema/users.ts';

export const passkeys = sqliteTable(
	'passkeys',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		uuid: text('uuid').notNull().unique(),
		user_id: integer('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		credential_id: text('credential_id').notNull().unique(),
		public_key: text('public_key').notNull(),
		counter: integer('counter').notNull().default(0),
		transports: text('transports'),
		device_type: text('device_type').notNull(),
		backed_up: integer('backed_up', { mode: 'boolean' }).notNull().default(false),
		name: text('name'),
		created_at: integer('created_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql`(unixepoch() * 1000)`),
		updated_at: integer('updated_at', { mode: 'timestamp_ms' })
			.notNull()
			.default(sql<number>`0`)
			.$onUpdate(() => new Date()),
	},
	(table) => [index('passkeys_idx_user_id').on(table.user_id)],
);
