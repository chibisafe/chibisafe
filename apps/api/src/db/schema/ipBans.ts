import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const ipBans = sqliteTable('ip_bans', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	uuid: text('uuid').notNull().unique(),
	ip: text('ip').notNull().unique(),
	reason: text('reason'),
	created_at: integer('created_at', { mode: 'timestamp_ms' })
		.notNull()
		.default(sql`(unixepoch() * 1000)`),
	updated_at: integer('updated_at', { mode: 'timestamp_ms' })
		.notNull()
		.default(sql<number>`0`)
		.$onUpdate(() => new Date()),
});
